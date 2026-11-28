import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export const MAX_INLINE_BYTES = 4_000_000;
export const MAX_PRIVATE_BYTES = 50 * 1024 * 1024;

export async function appendRecoveryAudio(form: FormData, meetingId: string, audio: Blob, name: string) {
  if (audio.size <= MAX_INLINE_BYTES) {
    form.append("audio", audio, name);
    return;
  }
  if (audio.size > MAX_PRIVATE_BYTES) throw new Error("El almacenamiento privado admite hasta 50 MiB por archivo.");
  const response = await fetch("/api/transcriptions/upload", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ meetingId }),
  });
  const upload = await response.json();
  if (!response.ok) throw new Error(upload.error ?? "No se pudo preparar la carga privada.");
  const { error } = await createSupabaseBrowserClient().storage.from("acta-audio-recovery")
    .uploadToSignedUrl(upload.path, upload.token, audio, { contentType: audio.type.split(";")[0] });
  if (error) throw new Error("No se pudo guardar el audio en el almacenamiento privado.");
  form.append("uploadId", upload.id);
}
