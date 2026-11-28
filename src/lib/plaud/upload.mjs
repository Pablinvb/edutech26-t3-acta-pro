import { createHash } from "node:crypto";

export function obligatorio(condicion, mensaje) { if (!condicion) throw new Error(mensaje); }

export async function respuestaApi(base, token, ruta, method = "GET", data) {
  const respuesta = await fetch(new URL(ruta, base), {
    method,
    headers: { Authorization: "Bearer " + token, ...(data ? { "content-type": "application/json" } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(60000),
    redirect: "error",
  });
  const json = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    throw new Error("ACTA PRO (" + respuesta.status + "): " + String(json.error ?? "Solicitud rechazada").slice(0, 240));
  }
  return json;
}

export function claveArchivo(meetingId, fileId) {
  return "plaud-cli-" + createHash("sha256").update(meetingId + ":" + fileId).digest("hex");
}

export async function subirArchivo({ base, token, meetingId, fileId, segundos, audio, tipo }) {
  const idem = claveArchivo(meetingId, fileId);
  const huella = createHash("sha256").update(audio).digest("hex");
  const { session: sesion, creada } = await respuestaApi(base, token, "/api/capture/sessions", "POST", {
    meetingId: meetingId, source: "archivo", idempotencyKey: idem,
  });
  if (!creada || sesion.state !== "disconnected") {
    throw new Error("Sesion ya iniciada en estado " + sesion.state + ". No repetir la importacion: revisar su estado.");
  }
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/recording", "POST", { action: "start" });
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/recording", "POST", {
    action: "stop", duracionSegundos: segundos,
  });
  const destino = await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/audio", "POST");
  obligatorio(destino.bucket === "acta-audio-recovery" && destino.path && destino.token,
    "El destino de almacenamiento no coincide con el contrato.");
  const { createClient } = await import("@supabase/supabase-js");
  const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const { error } = await storage.storage.from(destino.bucket).uploadToSignedUrl(
    destino.path, destino.token, audio, { contentType: tipo.startsWith("audio/") ? tipo : "audio/mpeg" },
  );
  obligatorio(!error, "Fallo la transferencia privada de audio: " + (error?.message ?? ""));
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/audio", "PATCH", {
    bytes: audio.length, sha256: huella,
  });
  return sesion.id;
}
