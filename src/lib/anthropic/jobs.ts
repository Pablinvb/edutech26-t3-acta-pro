import { createHash, createHmac } from "node:crypto";
import { buildMinutesUserMessage } from "./prompt";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getEnv } from "@/lib/env";
import type { MeetingDetail, TranscriptSegment } from "@/lib/types";

export function generationFingerprint(
  detail: MeetingDetail,
  segments: TranscriptSegment[],
  speakers: Record<string, string>,
) {
  return createHash("sha256")
    .update(buildMinutesUserMessage(detail, segments, speakers))
    .digest("hex");
}

export function realGenerationAfterDemo(inputFingerprint: string) {
  return createHash("sha256").update("anthropic:transcripcion-v1:" + inputFingerprint).digest("hex");
}

export function dispatchToken(jobId: string) {
  return createHmac("sha256", getEnv().SUPABASE_SERVICE_ROLE_KEY!)
    .update("acta/generation/" + jobId)
    .digest("hex");
}

/** La ruta de Netlify, que es la única que existe en el sitio desplegado. */
export const RUTA_FONDO_NETLIFY = "/.netlify/functions/minutes-background";

/** El ejecutor local, que solo existe con `ACTA_LOCAL_JOB_RUNNER` activada. */
export const RUTA_FONDO_LOCAL = "/api/dev/minutes-background";

/**
 * Dónde tiene que despachar el cliente.
 *
 * Lo decide el servidor y viaja en la respuesta de `enqueue`, en lugar de que
 * el navegador pruebe una ruta y, si da 404, pruebe la otra. El servidor sabe
 * cómo está configurado; el navegador tendría que adivinarlo, y un 404 puede
 * significar muchas cosas además de «esta ruta no existe aquí».
 */
export function ejecutorLocalHabilitado(): boolean {
  const env = getEnv();
  // La pila local de ACTA PRO es un entorno cerrado de desarrollo.
  // No basta con una variable en un despliegue remoto para abrir el ejecutor.
  const desarrolloLocal = env.NEXT_PUBLIC_APP_URL === "http://127.0.0.1:3188" &&
    env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321";
  if (process.env.NETLIFY === "true") return false;
  if (desarrolloLocal) return true;
  if (!env.ACTA_LOCAL_JOB_RUNNER) return false;
  if (env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321") return true;
  // La pila de ensayo usa puertos propios y exclusivamente el proveedor simulado.
  return env.ACTA_MINUTES_PROVIDER === "simulado" &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? "") &&
    /^http:\/\/(localhost|127\.0\.0\.1):[1-9]\d{0,4}$/.test(env.NEXT_PUBLIC_APP_URL ?? "");
}

export function rutaDeDespacho(): string {
  return ejecutorLocalHabilitado() ? RUTA_FONDO_LOCAL : RUTA_FONDO_NETLIFY;
}

export async function dispatch(jobId: string) {
  const origin = process.env.DEPLOY_URL || getEnv().NEXT_PUBLIC_APP_URL;
  const response = await fetch(
    new URL(rutaDeDespacho(), origin),
    {
      method: "POST",
      headers: { "X-Acta-Job": dispatchToken(jobId) },
      body: jobId,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    },
  );
  if (response.status !== 202)
    throw new Error("No se pudo iniciar el trabajo.");
}

export async function enqueue(
  meetingId: string,
  institutionId: string,
  actorId: string,
  fingerprint: string,
) {
  const db = createSupabaseAdminClient();
  const table = db.from("generation_jobs");
  if (getEnv().ACTA_MINUTES_PROVIDER === "anthropic") {
    const previous = await table.select("state,generator").eq("meeting_id", meetingId)
      .eq("institution_id", institutionId).eq("fingerprint", fingerprint).maybeSingle();
    if (previous.error) throw new Error("No se pudo verificar el trabajo previo.");
    if (!previous.data || (previous.data.state === "completed" && previous.data.generator === "demo")) {
      fingerprint = realGenerationAfterDemo(fingerprint);
    }
  }
  const { error } = await table.upsert(
    {
      meeting_id: meetingId,
      institution_id: institutionId,
      actor_id: actorId,
      fingerprint,
    },
    { onConflict: "meeting_id,fingerprint", ignoreDuplicates: true },
  );
  if (error) throw new Error("No se pudo encolar el borrador.");
  const { data, error: lookup } = await table
    .select("id,state")
    .eq("meeting_id", meetingId)
    .eq("institution_id", institutionId)
    .eq("fingerprint", fingerprint)
    .single();
  if (lookup || !data) throw new Error("Trabajo no disponible.");
  return {
    jobId: data.id,
    state: data.state,
    dispatchToken: dispatchToken(data.id),
    dispatchPath: rutaDeDespacho(),
  };
}
