import { ApiError } from "@/lib/api/error";
import { obtenerSesion, type CaptureSession } from "@/lib/capture/repository";
import { requireMeetingAccess, type Session } from "@/lib/session";

/**
 * Carga una sesión de captura comprobando que quien pregunta puede verla.
 *
 * Está en un módulo propio porque **todas** las rutas de captura tienen que
 * hacer exactamente esto, y repetirlo en cada una es cómo se acaba olvidando en
 * alguna. La comprobación se delega en `requireMeetingAccess`, que es la misma
 * que usa el resto de la aplicación: así el aislamiento institucional de la
 * captura no es una implementación aparte que pueda divergir.
 *
 * Nótese el orden: primero se mira la institución de la **sesión**, antes de
 * preguntar por la reunión. Si la sesión es de otra institución, la respuesta
 * es la misma que si no existiera —404—, para no confirmar su existencia a
 * quien no debería saberlo.
 */
export async function cargarSesion(
  session: Session,
  sessionId: string,
): Promise<CaptureSession> {
  const sesion = await obtenerSesion(sessionId);
  if (!sesion || sesion.institution_id !== session.institution.id) {
    throw new ApiError(404, "La sesión de captura no existe o no está disponible.");
  }
  await requireMeetingAccess(session, sesion.meeting_id);
  return sesion;
}

/** Variante que además exige sesión con base real, no de demostración. */
export async function cargarSesionDeDocente(
  session: Session,
  sessionId: string,
): Promise<CaptureSession> {
  if (session.mode !== "supabase") {
    throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
  }
  return cargarSesion(session, sessionId);
}
