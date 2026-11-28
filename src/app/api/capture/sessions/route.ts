import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { abrirSesion, sesionActiva } from "@/lib/capture/repository";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Sesiones de captura.
 *
 * **Estos endpoints son de ACTA PRO, no de PLAUD.** No son un espejo de la API
 * oficial ni se parecen a ella a propósito: son el contrato entre ACTA PRO y su
 * propia aplicación intermediaria. PLAUD no los conoce y no los llama nunca.
 *
 * Quien los llama es una persona autenticada —hoy desde el navegador, mañana
 * desde ACTA PRO Connect con la sesión de esa misma persona—, y por eso cada
 * uno comprueba el acceso a la reunión antes de hacer nada: misma institución y
 * docente responsable o administración, igual que el resto de la aplicación.
 */

const cuerpoNuevaSesion = z.object({
  meetingId: z.uuid(),
  source: z.enum(["microfono", "plaud", "archivo"]),
  /**
   * La clave de idempotencia la pone el cliente, y tiene que sobrevivir a sus
   * propios reintentos: si la regenerara en cada intento, cada reintento
   * abriría una sesión distinta y no serviría de nada.
   */
  idempotencyKey: z.string().min(8).max(128),
});

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }

    const cuerpo = await readJson(request, cuerpoNuevaSesion);
    await requireMeetingAccess(session, cuerpo.meetingId);
    await checkRateLimit(session, "capture-open", 20);

    const { sesion, creada } = await abrirSesion({
      meetingId: cuerpo.meetingId,
      institutionId: session.institution.id,
      actorId: session.profile.id,
      source: cuerpo.source,
      idempotencyKey: cuerpo.idempotencyKey,
    });

    if (creada) {
      await session.repository.appendAudit({
        institution_id: session.institution.id,
        actor_id: session.profile.id,
        meeting_id: cuerpo.meetingId,
        action: "capture.opened",
        metadata_json: { source: cuerpo.source, session_id: sesion.id },
      });
    }

    // 200 y no 201 cuando es un reintento: no se creó nada nuevo, y un cliente
    // que distinga los dos códigos puede saber que su reintento llegó tarde.
    return NextResponse.json(
      { session: sesion, creada },
      { status: creada ? 201 : 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/** La captura sin terminar de una reunión, si la hay. */
export async function GET(request: Request) {
  try {
    const session = await requireApiSession(request);
    const meetingId = new URL(request.url).searchParams.get("meetingId");
    const id = z.uuid().parse(meetingId);
    await requireMeetingAccess(session, id);

    return NextResponse.json(
      { session: await sesionActiva(id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
