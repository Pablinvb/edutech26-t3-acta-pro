import { NextResponse } from "next/server";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { ApiError, toErrorResponse } from "@/lib/api/http";
import { assertTransition } from "@/lib/meeting-state";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** Reabre un acta aprobada SOLO antes de firmar o emitir un PDF final. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;
    const minutes = await session.repository.getMinutes(id);
    if (!minutes) throw new ApiError(404, "El acta no existe.");
    const meeting = await requireMeetingAccess(session, minutes.meeting_id);
    const latest = await session.repository.getLatestMinutes(minutes.meeting_id);
    if (latest?.id !== id) throw new ApiError(409, "Hay una versión posterior del acta.");
    if (meeting.status !== "approved" || minutes.status !== "approved") {
      throw new ApiError(409, "Solo pueden reabrirse actas aprobadas y todavía sin firmar.");
    }
    const [signatures, documents] = await Promise.all([
      session.repository.listSignatures(id),
      session.repository.listDocuments(session.institution.id, { studentId: (await session.repository.getMeetingDetail(minutes.meeting_id))!.student.id }),
    ]);
    if (signatures.length > 0 || documents.some(d => d.document.minutes_id === id && d.document.kind === "final")) {
      throw new ApiError(409, "El acta ya tiene firmas o un PDF final; no puede reabrirse.");
    }
    assertTransition(meeting.status, "draft");

    // El expediente aprobado no debe continuar editable si no pudo reabrirse el acta.
    await session.repository.updateMinutes(id, { status: "draft", approved_at: null });
    try {
      await session.repository.updateMeeting(meeting.id, { status: "draft" });
    } catch {
      await session.repository.updateMinutes(id, { status: "approved", approved_at: minutes.approved_at });
      throw new ApiError(409, "No fue posible reabrir la reunión; no se modificó la aprobación.");
    }
    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: meeting.id,
      action: "minutes.reopened",
      metadata_json: { minutes_id: id, version: minutes.version, reason: "correcciones antes de firmas" },
    });
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toErrorResponse(error); }
}
