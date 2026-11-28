import { NextResponse } from "next/server";

import { toErrorResponse } from "@/lib/api/http";
import { cargarSesion, cargarSesionDeDocente } from "@/lib/capture/access";
import { cancelarSesion, listarEventos } from "@/lib/capture/repository";
import { estadoDeVinculacion } from "@/lib/capture/devices";
import { esTerminal } from "@/lib/capture/state";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Estado de la captura: conexión, grabación y progreso.
 *
 * Es lo que la pantalla consulta mientras una captura está en curso, así que
 * devuelve de una vez todo lo que hay que enseñar y nada más. No incluye texto
 * de la transcripción: para eso están los segmentos de la reunión, que tienen
 * sus propias reglas de acceso.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesion(session, id);
    const eventos = await listarEventos(sesion.id);

    return NextResponse.json(
      {
        session: sesion,
        terminal: esTerminal(sesion.state),
        // El dispositivo nunca se da por conectado desde aquí: el servidor no
        // lo ve. Lo que se informa es qué falta para poder vincularlo.
        vinculacion: estadoDeVinculacion(),
        eventos: eventos.map((evento) => ({
          evento: evento.event,
          estado: evento.state,
          ocurrido_en: evento.created_at,
          payload: evento.payload,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** Cancela la captura y libera la reunión para poder abrir otra. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession(request);
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const cancelada = await cancelarSesion(sesion);

    // La cancelación es una acción de una persona, no un evento del
    // dispositivo, así que su rastro va a la auditoría y no a `capture_events`.
    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: sesion.meeting_id,
      action: "capture.cancelled",
      metadata_json: { session_id: sesion.id, desde: sesion.state },
    });

    return NextResponse.json({ session: cancelada }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
