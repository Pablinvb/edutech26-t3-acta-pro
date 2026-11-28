import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api/error";
import { avanzar, BUCKET_AUDIO, type CaptureSession } from "@/lib/capture/repository";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Recepción del audio de una captura.
 *
 * Está fuera de la ruta HTTP por una razón concreta: la comprobación contra el
 * almacenamiento es la parte que de verdad puede fallar, y dentro de un
 * manejador de Next no se puede probar sin montar media aplicación. Aquí sí.
 */

/**
 * Dónde vive el audio de una sesión.
 *
 * La institución va primera a propósito: así cualquier política de
 * almacenamiento puede acotar por prefijo sin tener que interpretar la ruta.
 * Es también determinista —se deriva de la sesión, no se guarda y se lee—, de
 * modo que un cliente no puede pedir que el audio se escriba en otro sitio.
 */
export function rutaDelAudio(sesion: CaptureSession): string {
  return [sesion.institution_id, sesion.meeting_id, "captura", sesion.id].join("/");
}

/**
 * Prepara el destino privado y devuelve un permiso de subida de un solo uso.
 *
 * El audio no pasa por el servidor de ACTA PRO: el cliente sube directamente al
 * almacenamiento. Hacer de intermediario de un archivo grande no añade ninguna
 * garantía que esta URL firmada no dé ya, y el cuerpo que admite una función de
 * Netlify deja el tope real en unos 4,5 MB -codifica el binario en base64-.
 */
export async function prepararDestino(sesion: CaptureSession): Promise<{
  path: string;
  token: string;
  bucket: string;
}> {
  if (sesion.state !== "transferring") {
    throw new ApiError(409, "El audio solo se recibe después de detener la grabación.");
  }

  const path = rutaDelAudio(sesion);
  const { data, error } = await createSupabaseAdminClient()
    .storage.from(BUCKET_AUDIO)
    .createSignedUploadUrl(path);
  if (error || !data) throw new ApiError(503, "No se pudo preparar la carga privada.");

  return { path, token: data.token, bucket: BUCKET_AUDIO };
}

/**
 * Confirma que el audio llegó, comprobando que está donde dice estar.
 *
 * La comprobación es el punto de toda esta función. Sin ella, un cliente podría
 * declarar una transferencia que nunca ocurrió y la sesión avanzaría a
 * `transcribing` para pedir —y pagar— la transcripción de un archivo que no
 * existe. Se cotejan además los bytes: si no coinciden con lo que hay subido,
 * la transferencia se quedó a medias y seguir produciría un acta incompleta sin
 * que nadie se diera cuenta.
 *
 */
export async function confirmarTransferencia(
  sesion: CaptureSession,
  bytes: number,
  sha256: string,
): Promise<CaptureSession> {
  const path = rutaDelAudio(sesion);
  const carpeta = path.slice(0, path.lastIndexOf("/"));
  const nombre = path.slice(path.lastIndexOf("/") + 1);

  const listado = await createSupabaseAdminClient()
    .storage.from(BUCKET_AUDIO)
    .list(carpeta, { search: nombre, limit: 1 });
  const archivo = listado.data?.find((entrada) => entrada.name === nombre);
  if (!archivo) {
    throw new ApiError(409, "No hay audio en el destino de esta captura.");
  }

  const subidos = Number((archivo.metadata as { size?: unknown } | null)?.size ?? Number.NaN);
  if (Number.isFinite(subidos) && subidos !== bytes) {
    throw new ApiError(
      409,
      `El audio subido mide ${subidos} bytes y se declararon ${bytes}. La transferencia quedó incompleta.`,
    );
  }

  const descarga = await createSupabaseAdminClient().storage.from(BUCKET_AUDIO).download(path);
  if (descarga.error || !descarga.data) throw new ApiError(503, "No se pudo verificar el audio guardado.");
  const binario = Buffer.from(await descarga.data.arrayBuffer());
  if (binario.length !== bytes || createHash("sha256").update(binario).digest("hex") !== sha256) {
    throw new ApiError(409, "El audio guardado no coincide con el original.");
  }

  return avanzar(
    sesion,
    "audio.transferred",
    { bytes, sha256 },
    { audio_path: path, audio_sha256: sha256 },
  );
}
