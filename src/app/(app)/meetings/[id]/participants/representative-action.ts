"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function saveRepresentative(_previous: { message: string }, form: FormData) {
  const schema = z.object({
    meeting: z.uuid(), student: z.uuid(), participant: z.union([z.uuid(), z.literal("")]),
    rep: z.union([z.uuid(), z.literal("")]), name: z.string().trim().max(160),
    relationship: z.string().trim().max(120), email: z.union([z.email().max(254), z.literal("")]), confirmed: z.literal("on"),
  });
  const result = schema.safeParse(Object.fromEntries(form));
  if (!result.success) return { message: "Revisa los datos y confirma la identidad y la relación legal." };
  const p = result.data;
  const session = await requireSession();
  const meeting = await requireMeetingAccess(session, p.meeting);
  if (session.mode !== "supabase" || session.profile.id !== meeting.teacher_id ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" || process.env.NEXT_PUBLIC_APP_URL !== "http://127.0.0.1:3188") {
    return { message: "Operación disponible para el docente responsable en desarrollo local." };
  }
  const { error } = await createSupabaseAdminClient().rpc("register_meeting_representative", {
    p_meeting: meeting.id, p_actor: session.profile.id, p_student: p.student, p_participant: p.participant || null,
    p_rep: p.rep || null, p_name: p.name, p_email: p.email || null, p_relationship: p.relationship, p_confirmed: true,
  });
  if (error) return { message: error.code === "P0001" ? error.message : "No se pudo guardar la relación. Actualiza la página y comprueba las fichas." };
  revalidatePath("/meetings/" + meeting.id, "layout");
  return { message: p.participant ? "Ficha vinculada al participante. Se conservaron el consentimiento y los hablantes." : "Ficha registrada. Selecciona al representante entre las personas presentes." };
}
