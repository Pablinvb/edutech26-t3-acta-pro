import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { avanzar, cambiarSinEvento, type CaptureSession } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

const cuerpo = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({
    action: z.literal("stop"),
    /** Duración real de la grabación, para cotejarla con el audio que llegue. */
    duracionSegundos: z.number().nonnegative().max(12 * 3600),
  }),
]);

/**
 * Deja constancia de que una grabación empezó o terminó.
 *
 * Esta ruta **no graba**. La grabación la hace el micrófono del navegador o el
 * dispositivo externo; aquí solo se registra, porque el estado y el historial
 * viven en el servidor y no en el cliente que podría cerrarse a mitad.
 *
 * `stop` lleva a `transferring`, no a `transcribing`: entre detener y tener el
 * audio arriba hay una transferencia que puede tardar y fallar, y fingir que no
 * existe sería dejar la sesión mintiendo durante ese rato.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const datos = await readJson(request, cuerpo);

    if (datos.action === "start") {
      // Sin consentimiento no se graba, por la misma razón y con la misma regla
      // que en la grabación con micrófono: es una condición de la reunión, no
      // de la fuente de captura.
      const participantes = await session.repository.listParticipants(sesion.meeting_id);
      if (
        participantes.length === 0 ||
        !participantes.every((p) => p.consent_status === "granted")
      ) {
        throw new ApiError(
          403,
          "No se puede grabar sin el consentimiento de todas las personas participantes.",
        );
      }

      const lista = await prepararParaGrabar(sesion);
      const grabando = await avanzar(lista, "recording.started");
      return NextResponse.json({ session: grabando }, { headers: { "Cache-Control": "no-store" } });
    }

    const detenida = await avanzar(sesion, "recording.stopped", {
      duracion_segundos: datos.duracionSegundos,
    });
    return NextResponse.json({ session: detenida }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * Lleva la sesión hasta `connected`, que es desde donde se puede grabar.
 *
 * Para el micrófono del equipo y para un archivo no hay aparato que emparejar:
 * «conectado» significa que la fuente local está lista, y el servidor puede
 * darlo por bueno porque no hay nada que comprobar por Bluetooth.
 *
 * Para PLAUD **no**. Ahí `connected` solo lo concede la ruta de vinculación,
 * tras autorizar el dispositivo. Si se permitiera este atajo, una captura con
 * PLAUD podría empezar a grabar sin que nadie haya visto el aparato, que es
 * exactamente lo que no debe pasar.
 */
async function prepararParaGrabar(sesion: CaptureSession): Promise<CaptureSession> {
  if (sesion.state === "connected") return sesion;

  if (sesion.source === "plaud") {
    throw new ApiError(
      409,
      "No hay un dispositivo PLAUD vinculado. Vincúlelo antes de iniciar la grabación.",
    );
  }

  const emparejando = await cambiarSinEvento(sesion, "connecting");
  return cambiarSinEvento(emparejando, "connected");
}
