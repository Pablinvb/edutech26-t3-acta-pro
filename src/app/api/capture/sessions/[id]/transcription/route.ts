import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import {
  pedirAPlaud,
  recogerDePlaud,
  transcribirAhora,
  type ResultadoTranscripcion,
} from "@/lib/capture/flow";
import { avanzar, marcarFallida } from "@/lib/capture/repository";
import { completarCaptura } from "@/lib/capture/complete";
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
    const session = await requireApiSession();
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
    // Prevención de duplicados. La columna `provider` solo se escribe al
    // solicitar, de modo que encontrarla puesta significa que ya hubo una
    // solicitud: ni un reintento del cliente ni un doble clic deben pagar dos.
    if (sesion.provider) {
      throw new ApiError(
        409,
        `Ya se solicitó la transcripción a «${sesion.provider}». Consulte el progreso en lugar de volver a pedirla.`,
      );
    }

    if (proveedor === "plaud") {
      const referencia = await pedirAPlaud(sesion);
      const pedida = await avanzar(
        sesion,
        "transcription.requested",
        { proveedor },
        { provider: proveedor, provider_transcription_id: referencia },
      );
      return NextResponse.json(
        { session: pedida, pendiente: true },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    }

    const pedida = await avanzar(
      sesion,
      "transcription.requested",
      { proveedor },
      { provider: proveedor },
    );

    let resultado: ResultadoTranscripcion;
    try {
      resultado = await transcribirAhora(pedida, proveedor);
    } catch (fallo) {
      // La sesión no se queda diciendo que está transcribiendo algo que ya
      // falló. El motivo se traduce antes de guardarlo: el error crudo del
      // proveedor puede traer fragmentos de lo que se dijo.
      await marcarFallida(
        pedida,
        proveedor,
        fallo instanceof ApiError ? fallo.message : "El proveedor de transcripción falló.",
      ).catch(() => undefined);
      throw fallo;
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
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);

    if (sesion.state === "completed") {
      const segmentos = await session.repository.listSegments(sesion.meeting_id);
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

    if (sesion.state !== "transcribing" || sesion.provider !== "plaud") {
      return NextResponse.json(
        { estado: sesion.state, proveedor: sesion.provider, pendiente: sesion.state === "transcribing" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!sesion.provider_transcription_id) {
      throw new ApiError(409, "La solicitud a PLAUD no dejó identificador que consultar.");
    }

    let resultado: ResultadoTranscripcion | null;
    try {
      resultado = await recogerDePlaud(sesion.provider_transcription_id);
    } catch (fallo) {
      await marcarFallida(
        sesion,
        "plaud",
        fallo instanceof ApiError ? fallo.message : "PLAUD falló al entregar la transcripción.",
      ).catch(() => undefined);
      throw fallo;
    }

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
