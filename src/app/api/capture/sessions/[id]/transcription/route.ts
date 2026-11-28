import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import {
  pedirAPlaud,
  prepararAudioPlaud,
  recogerDePlaud,
  transcribirAhora,
  type ResultadoTranscripcion,
} from "@/lib/capture/flow";
import {
  avanzar,
  confirmarProveedor,
  marcarFallida,
  reservarProveedor,
} from "@/lib/capture/repository";
import { asegurarEtapaHablantes, completarCaptura } from "@/lib/capture/complete";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

const cuerpo = z.object({ proveedor: z.enum(["deepgram", "plaud", "simulado"]) });

/**
 * Solicita la transcripción del audio de una captura.
 *
 * Dos comportamientos según quién transcriba, y la diferencia no es un capricho:
 *
 * - **Deepgram y el simulado** terminan dentro de esta petición y devuelven el
 *   acta lista para la pantalla de hablantes. Caben en los treinta segundos que
 *   dura una función sincrónica en este plan.
 * - **PLAUD** no. Su mecanismo documentado es consultar cada cinco segundos
 *   hasta veinte minutos, así que aquí se encarga y se responde `202`. El
 *   resultado se recoge en las consultas sucesivas del `GET`.
 *
 * Y una sola solicitud por captura. La segunda se rechaza: cada transcripción
 * se paga, y un doble clic no debería costar dos.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const { proveedor } = await readJson(request, cuerpo);
    await checkRateLimit(session, "capture-transcribe", 10);

    if (sesion.state === "completed") {
      throw new ApiError(409, "Esta captura ya tiene su transcripción guardada.");
    }
    if (sesion.state !== "transcribing") {
      throw new ApiError(
        409,
        "La transcripción se solicita después de transferir el audio.",
      );
    }
    // Prevención de duplicados, en dos casos que **no** son el mismo.
    if (sesion.provider && sesion.provider_confirmed) {
      throw new ApiError(
        409,
        `Ya se solicitó la transcripción a «${sesion.provider}». Consulte el progreso en lugar de volver a pedirla.`,
      );
    }
    if (sesion.provider && !sesion.provider_confirmed) {
      // El caso dudoso: se llamó al proveedor y no se sabe si la llamada llegó.
      // Reintentar aquí es exactamente lo que podría pagar dos veces, así que
      // se niega y se dice por qué en lugar de dejar que alguien lo descubra en
      // la factura.
      throw new ApiError(
        409,
        `Se solicitó la transcripción a «${sesion.provider}» y no se pudo confirmar que la petición llegara. ` +
          "Puede haber un trabajo ya encargado. Consulte el progreso antes de volver a pedirla.",
      );
    }

    // **Se reserva antes de llamar.** Si se llamara primero y la respuesta se
    // perdiera, la sesión quedaría sin proveedor y un reintento pediría otra
    // vez: dos trabajos y dos cargos por el mismo audio. Reservando primero, el
    // peor caso es una sesión reservada sin confirmar, que se puede mirar; un
    // cobro doble no se puede deshacer.
    //
    // La reserva es condicional en la base: dos clics simultáneos no pueden
    // reservar los dos.
    const audioPlaud = proveedor === "plaud" ? await prepararAudioPlaud(sesion) : null;
    const reservada = await reservarProveedor(sesion, proveedor);

    if (proveedor === "plaud") {
      if (!audioPlaud) throw new ApiError(503, "Falta la URL del audio preparado.");
      // Ante una respuesta perdida se conserva la reserva para reconciliación.
      const referencia = await pedirAPlaud(audioPlaud);
      const confirmada = await confirmarProveedor(reservada, referencia);
      const pedida = await avanzar(confirmada, "transcription.requested", { proveedor });
      return NextResponse.json(
        { session: pedida, pendiente: true },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    }

    let resultado: ResultadoTranscripcion;
    try {
      resultado = await transcribirAhora(reservada, proveedor);
    } catch (fallo) {
      // La sesión no se queda diciendo que está transcribiendo algo que ya
      // falló. El motivo se traduce antes de guardarlo: el error crudo del
      // proveedor puede traer fragmentos de lo que se dijo.
      await marcarFallida(
        reservada,
        proveedor,
        fallo instanceof ApiError ? fallo.message : "El proveedor de transcripción falló.",
      ).catch(() => undefined);
      throw fallo;
    }

    const confirmada = await confirmarProveedor(reservada, null);
    const pedida = await avanzar(confirmada, "transcription.requested", { proveedor });
    if (resultado.segments.length === 0) {
      const motivo = "El proveedor procesó el audio, pero no devolvió palabras con marcas de tiempo.";
      await marcarFallida(pedida, proveedor, motivo);
      throw new ApiError(422, motivo);
    }

    return NextResponse.json(await completarCaptura(session, pedida, proveedor, resultado), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * Consulta el progreso.
 *
 * Para PLAUD, cada llamada pregunta una vez a su plataforma y, si ya está,
 * guarda los segmentos y cierra la sesión. Es la espera de veinte minutos
 * repartida en consultas, que es la única forma de hacerla sin una función en
 * segundo plano dedicada.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);

    if (sesion.state === "completed") {
      const segmentos = await session.repository.listSegments(sesion.meeting_id);
      if (segmentos.length > 0) await asegurarEtapaHablantes(session, sesion.meeting_id);
      return NextResponse.json(
        {
          estado: "completed",
          proveedor: sesion.provider,
          simulado: sesion.provider === "simulado",
          intervenciones: segmentos.length,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (sesion.state === "transcribing" && sesion.provider && !sesion.provider_confirmed) {
      return NextResponse.json({ estado: "resultado_incierto", proveedor: sesion.provider, requiereRevision: true },
        { headers: { "Cache-Control": "no-store" } });
    }

    if (sesion.state !== "transcribing" || sesion.provider !== "plaud") {
      return NextResponse.json(
        { estado: sesion.state, proveedor: sesion.provider, pendiente: sesion.state === "transcribing" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!sesion.provider_transcription_id) {
      throw new ApiError(409, "La solicitud a PLAUD no dejó identificador que consultar.");
    }

    const resultado = await recogerDePlaud(sesion.provider_transcription_id);

    if (!resultado) {
      return NextResponse.json(
        { estado: "transcribing", proveedor: "plaud", pendiente: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(await completarCaptura(session, sesion, "plaud", resultado), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
