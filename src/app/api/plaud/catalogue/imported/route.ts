import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, readJson, toErrorResponse } from "@/lib/api/http";
import { obtenerSesion } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * El agente informa del resultado de una importación.
 *
 * Se llama **después** de haber subido el audio por los endpoints de captura
 * normales, que son los mismos que usa el micrófono del navegador. Esta ruta no
 * mueve audio: solo ata la grabación de PLAUD con la captura que se creó, para
 * que la lista pueda decir «esta ya se importó» sin tener que adivinarlo.
 *
 * Y acepta el fracaso, que es igual de importante: si el agente no pudo traer
 * el audio, lo dice aquí y el docente lo ve en su pantalla en lugar de quedarse
 * mirando una grabación que nunca avanza.
 */

const cuerpo = z.discriminatedUnion("resultado", [
  z.object({
    resultado: z.literal("importada"),
    fileId: z.string().regex(/^f_[a-f0-9]{32}$/),
    captureSessionId: z.uuid(),
  }),
  z.object({
    resultado: z.literal("fallida"),
    fileId: z.string().regex(/^f_[a-f0-9]{32}$/),
    // Motivo legible, no el error crudo: puede traer rutas o enlaces firmados.
    motivo: z.string().trim().min(1).max(300),
  }),
]);

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const datos = await readJson(request, cuerpo);
    const db = createSupabaseAdminClient();

    const pending = await db.from("plaud_catalogue").select("requested_meeting_id")
      .eq("teacher_id",session.profile.id).eq("institution_id",session.institution.id).eq("file_id",datos.fileId)
      .is("capture_session_id",null).maybeSingle();
    const meetingId = pending.data?.requested_meeting_id;
    if(!meetingId) throw new ApiError(409,"La importación no está pendiente.");
    const key = "plaud-cli-" + createHash("sha256").update(meetingId+":"+datos.fileId).digest("hex");
    const campos =
      datos.resultado === "importada"
        ? await (async () => {
            // La captura tiene que existir y ser de la misma institución. Sin
            // esta comprobación, el agente podría atar el catálogo a una
            // captura ajena y la trazabilidad de la importación sería falsa.
            const captura = await obtenerSesion(datos.captureSessionId);
            if (!captura || captura.institution_id !== session.institution.id || captura.actor_id !== session.profile.id || captura.meeting_id !== meetingId || captura.idempotency_key !== key || !captura.audio_sha256) {
              throw new ApiError(404, "La captura indicada no existe o no está disponible.");
            }
            return {
              capture_session_id: datos.captureSessionId,
              imported_at: new Date().toISOString(),
              failure_reason: null,
            };
          })()
        : { failure_reason: "La importación falló. Revise el agente autorizado.", requested_meeting_id: null, requested_at: null };

    const { data, error } = await db
      .from("plaud_catalogue")
      .update(campos)
      .eq("teacher_id", session.profile.id)
      .eq("institution_id", session.institution.id)
      .eq("file_id", datos.fileId)
      .eq("requested_meeting_id",meetingId).is("capture_session_id",null)
      .select("id,file_id,capture_session_id,imported_at,failure_reason")
      .maybeSingle();

    if (error) throw new ApiError(503, "No se pudo registrar el resultado de la importación.");
    if (!data) throw new ApiError(404, "Esa grabación no está en su catálogo.");

    return NextResponse.json({ recording: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
