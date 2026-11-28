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

  // Antes esto exigía además que la aplicación corriera en `127.0.0.1:3188`
  // contra el Supabase local, de modo que en el sitio desplegado la operación
  // no hacía nada y el problema que viene a resolver seguía en pie.
  //
  // La cerradura de URL se retira porque **no era el control real** y daba una
  // falsa sensación de que lo era. Lo que de verdad autoriza esta operación son
  // dos cosas que siguen aquí y no se tocan:
  //
  //  1. Esta comprobación: sesión con base real y **el docente responsable de
  //     esta reunión**, no cualquier docente de la institución.
  //  2. Las guardas de `register_meeting_representative` en Postgres, que es
  //     donde está la autoridad: misma institución, el expediente sin firmas ni
  //     PDF definitivo, un solo representante por reunión, sin duplicar fichas
  //     ya vinculadas al estudiante, y registro en auditoría de qué se rectificó.
  //
  // Si alguna de esas falla, la función lanza y aquí se devuelve su mensaje.
  if (session.mode !== "supabase" || session.profile.id !== meeting.teacher_id) {
    return { message: "Solo el docente responsable de esta reunión puede registrar o rectificar al representante." };
  }
  const { error } = await createSupabaseAdminClient().rpc("register_meeting_representative", {
    p_meeting: meeting.id, p_actor: session.profile.id, p_student: p.student, p_participant: p.participant || null,
    p_rep: p.rep || null, p_name: p.name, p_email: p.email || null, p_relationship: p.relationship, p_confirmed: true,
  });
  if (error) return { message: error.code === "P0001" ? error.message : "No se pudo guardar la relación. Actualiza la página y comprueba las fichas." };
  revalidatePath("/meetings/" + meeting.id, "layout");
  return { message: p.participant ? "Ficha vinculada al participante. Se conservaron el consentimiento y los hablantes." : "Ficha registrada. Selecciona al representante entre las personas presentes." };
}
