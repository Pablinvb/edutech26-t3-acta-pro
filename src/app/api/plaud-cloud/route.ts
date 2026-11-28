import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claveArchivo, subirArchivo } from "@/lib/plaud/upload.mjs";

export const runtime = "nodejs";
const origen = "http://127.0.0.1:3188";
const fileId = z.string().regex(/^f_[a-f0-9]{32}$/);
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), meetingId: z.uuid(), page: z.number().int().min(1).max(1000) }),
  z.object({ action: z.literal("import"), meetingId: z.uuid(), fileId, seconds: z.number().positive().max(43200), consent: z.literal(true) }),
]);
const catalogue = z.object({
  recordings: z.array(z.object({ id: fileId, title: z.string(), date: z.string().nullable(), seconds: z.number().nullable() })).max(20),
  hasNext: z.boolean(),
});

async function bridge(path: string, key: string) {
  const res = await fetch("http://127.0.0.1:3190" + path, {
    headers: { "x-actapro-bridge-key": key }, redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(300000),
  }).catch(() => { throw new ApiError(503, "El puente está desconectado. Abre Iniciar PLAUD Cloud en el equipo."); });
  if (res.status === 413) throw new ApiError(413, "El audio supera los 45 MiB admitidos por el puente local.");
  if (res.status === 415) throw new ApiError(415, "El formato entregado por PLAUD no es compatible con el almacenamiento.");
  if (!res.ok) throw new ApiError(502, "El puente no pudo consultar PLAUD. Revisa su configuración y la sincronización del dispositivo.");
  return res;
}

export async function POST(request: Request) {
  try {
    if (process.env.NEXT_PUBLIC_APP_URL !== origen || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
      request.headers.get("host") !== "127.0.0.1:3188" || request.headers.get("origin") !== origen) {
      throw new ApiError(403, "PLAUD Cloud requiere el entorno de desarrollo local.");
    }
    const session = await requireApiSession();
    const key = process.env.ACTA_PLAUD_BRIDGE_KEY;
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new ApiError(503, "El puente está pendiente de configuración.");
    if (session.mode !== "supabase" || session.profile.id !== process.env.ACTA_PLAUD_TEACHER_ID) {
      throw new ApiError(403, "Esta cuenta docente no está vinculada al puente local.");
    }
    const body = await readJson(request, requestSchema);
    await requireMeetingAccess(session, body.meetingId);
    await checkRateLimit(session, "plaud-cloud-" + body.action, body.action === "list" ? 45 : 8);
    const db = await createSupabaseServerClient();
    const existing = (keys: string[]) => db.from("capture_sessions")
      .select("id,idempotency_key,state,provider,audio_sha256")
      .eq("institution_id", session.institution.id).eq("meeting_id", body.meetingId).in("idempotency_key", keys);
    if (body.action === "list") {
      const page = catalogue.parse(await (await bridge("/recordings?page=" + body.page, key)).json());
      const keys = page.recordings.map(r => claveArchivo(body.meetingId, r.id));
      const rows = keys.length ? await existing(keys) : { data: [], error: null };
      if (rows.error) throw new ApiError(503, "No se pudo consultar el historial de importación.");
      return NextResponse.json({ hasNext: page.hasNext, recordings: page.recordings.map((r, i) => {
        const saved = rows.data?.find(s => s.idempotency_key === keys[i]);
        return { ...r, capture: saved ? { id: saved.id, state: saved.state, hasAudio: !!saved.audio_sha256, hasProvider: !!saved.provider } : null };
      }) }, { headers: { "Cache-Control": "no-store" } });
    }

    const participants = await session.repository.listParticipants(body.meetingId);
    if (!participants.length || participants.some(p => p.consent_status !== "granted")) {
      throw new ApiError(403, "Registra el consentimiento de todos los participantes en la reunión.");
    }
    const found = await existing([claveArchivo(body.meetingId, body.fileId)]);
    if (found.error) throw new ApiError(503, "No se pudo consultar la captura.");
    if (found.data?.length) throw new ApiError(409, "Esta grabación ya tiene una captura en la reunión. Actualiza la lista para verla.");
    const auth = await db.auth.getSession();
    const token = auth.data.session?.access_token;
    if (!token || auth.data.session?.user.id !== session.profile.id) throw new ApiError(401, "Vuelve a iniciar sesión.");
    const download = await bridge("/audio/" + body.fileId, key);
    const bytes = Number(download.headers.get("content-length"));
    if (!(bytes > 0 && bytes <= 45 * 1024 * 1024)) throw new ApiError(422, "El audio está vacío o supera los 45 MiB.");
    const audio = Buffer.from(await download.arrayBuffer());
    if (audio.length !== bytes) throw new ApiError(409, "El audio recibido está incompleto.");
    const id = await subirArchivo({ base: origen, token, meetingId: body.meetingId, fileId: body.fileId,
      segundos: body.seconds, audio, tipo: download.headers.get("content-type") || "audio/mpeg" })
      .catch(() => { throw new ApiError(409, "No se completó la importación. Actualiza la lista y revisa la captura antes de repetir."); });
    await session.repository.appendAudit({ actor_id: session.profile.id, institution_id: session.institution.id,
      meeting_id: body.meetingId, action: "plaud.cloud.imported", metadata_json: { session_id: id, bytes, consent_confirmed: true } });
    return NextResponse.json({ sessionId: id });
  } catch (error) { return toErrorResponse(error); }
}
