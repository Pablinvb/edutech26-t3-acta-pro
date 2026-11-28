import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { completarCaptura } from "@/lib/capture/complete";
import { avanzar, marcarFallida } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";
import { mapearTranscripcionPlaud } from "@/lib/plaud/segments";

export const runtime = "nodejs";

const cuerpo = z.object({
  /**
   * La respuesta **tal como la devolvió PLAUD**, sin tocar.
   *
   * Que venga cruda es deliberado: normalizar en el cliente significaría tener
   * la misma traducción escrita dos veces, en dos lenguajes, y descubrir que
   * discrepan el día que PLAUD cambie un nombre de campo. La traducción vive en
   * un solo sitio, `src/lib/plaud/segments.ts`, y es este servidor quien la
   * aplica.
   */
  respuesta: z.unknown(),
});

/**
 * Recibe una transcripción que ACTA PRO Connect obtuvo por su cuenta.
 *
 * Existe porque la aplicación nativa es quien tiene el token del usuario y
 * quien sube el audio, de modo que puede acabar con la respuesta de PLAUD en la
 * mano antes de que el servidor la pida. En ese caso lo razonable es que la
 * entregue, no que el servidor vuelva a pedir —y a pagar— lo mismo.
 *
 * Lo que llega es una respuesta de proveedor, no segmentos ya formados: se
 * valida con el esquema estricto y, si no encaja, **falla diciendo qué claves
 * recibió** en lugar de guardar intervenciones mal alineadas. Un acta con los
 * tiempos corridos es peor que un error visible.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const { respuesta } = await readJson(request, cuerpo);

    if (sesion.state === "completed") {
      throw new ApiError(409, "Esta captura ya tiene su transcripción guardada.");
    }
    if (sesion.state !== "transcribing") {
      throw new ApiError(409, "Los segmentos se entregan después de transferir el audio.");
    }
    if (sesion.provider && sesion.provider !== "plaud") {
      throw new ApiError(
        409,
        `Esta captura se encargó a «${sesion.provider}». No se puede completar con una respuesta de PLAUD.`,
      );
    }

    // Si el servidor no fue quien pidió la transcripción, el historial tiene un
    // hueco: falta el evento de la solicitud. Se registra ahora, antes de dar
    // nada por completado, para que la secuencia de eventos siga siendo legible.
    const encargada = sesion.provider
      ? sesion
      : await avanzar(sesion, "transcription.requested", { proveedor: "plaud" }, { provider: "plaud" });

    let mapeada;
    try {
      mapeada = mapearTranscripcionPlaud(respuesta);
    } catch (fallo) {
      await marcarFallida(
        encargada,
        "plaud",
        fallo instanceof ApiError ? fallo.message : "La respuesta de PLAUD no se pudo interpretar.",
      ).catch(() => undefined);
      throw fallo;
    }

    return NextResponse.json(
      await completarCaptura(session, encargada, "plaud", {
        segments: mapeada.segments,
        duration: mapeada.duration,
        simulado: false,
        referenciaProveedor: encargada.provider_transcription_id,
      }),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
