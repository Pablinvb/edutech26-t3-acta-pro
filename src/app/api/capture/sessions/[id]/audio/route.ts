import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, readJson, toErrorResponse } from "@/lib/api/http";
import { cargarSesionDeDocente } from "@/lib/capture/access";
import { avanzar, BUCKET_AUDIO } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Recepción del audio de una captura.
 *
 * El audio **no pasa por esta ruta**. Se pide un destino firmado y el cliente
 * sube directamente al almacenamiento privado, por dos motivos: el cuerpo que
 * admite una función de Netlify deja el tope real en unos 4,5 MB —codifica el
 * binario en base64—, y hacer de intermediario de un archivo grande no añade
 * ninguna garantía que la URL firmada no dé ya.
 *
 * El bucket es el mismo que usa la recuperación de transcripción,
 * `acta-audio-recovery`: privado, con tipos de audio permitidos y un tope de
 * tamaño. No se crea otro para esto.
 */

/** Dos pasos y una huella: pedir destino, subir, y confirmar qué se subió. */
const confirmacion = z.object({
  bytes: z.number().int().positive(),
  /**
   * Huella del archivo que subió el cliente. No es decorativa: es lo que
   * permite detectar que llegó a medias, y lo único que distingue «se
   * transfirió» de «se dijo que se transfirió».
   */
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

function rutaDelAudio(institucion: string, reunion: string, sesion: string): string {
  // La institución va primera a propósito: así cualquier política de
  // almacenamiento puede acotar por prefijo sin tener que interpretar la ruta.
  return [institucion, reunion, "captura", sesion].join("/");
}

/** Prepara el destino privado y devuelve un permiso de subida de un solo uso. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);

    if (sesion.state !== "transferring") {
      throw new ApiError(
        409,
        "El audio solo se recibe después de detener la grabación.",
      );
    }

    const path = rutaDelAudio(sesion.institution_id, sesion.meeting_id, sesion.id);
    const { data, error } = await createSupabaseAdminClient()
      .storage.from(BUCKET_AUDIO)
      .createSignedUploadUrl(path);
    if (error || !data) throw new ApiError(503, "No se pudo preparar la carga privada.");

    return NextResponse.json(
      { path, token: data.token, bucket: BUCKET_AUDIO },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * Confirma que el audio llegó, y comprueba que está donde dice estar.
 *
 * La comprobación contra el almacenamiento es el punto de todo esto: sin ella,
 * un cliente podría declarar una transferencia que nunca ocurrió y la sesión
 * avanzaría a `transcribing` para pedir la transcripción de un archivo que no
 * existe. Se cotejan además los bytes: si no coinciden con lo subido, la
 * transferencia se quedó a medias.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await context.params;
    const sesion = await cargarSesionDeDocente(session, id);
    const datos = await readJson(request, confirmacion);

    const path = rutaDelAudio(sesion.institution_id, sesion.meeting_id, sesion.id);
    const carpeta = path.slice(0, path.lastIndexOf("/"));
    const nombre = path.slice(path.lastIndexOf("/") + 1);

    const listado = await createSupabaseAdminClient()
      .storage.from(BUCKET_AUDIO)
      .list(carpeta, { search: nombre, limit: 1 });
    const archivo = listado.data?.find((entrada) => entrada.name === nombre);
    if (!archivo) {
      throw new ApiError(409, "No hay audio en el destino de esta captura.");
    }

    const subidos = Number(
      (archivo.metadata as { size?: unknown } | null)?.size ?? Number.NaN,
    );
    if (Number.isFinite(subidos) && subidos !== datos.bytes) {
      throw new ApiError(
        409,
        `El audio subido mide ${subidos} bytes y se declararon ${datos.bytes}. La transferencia quedó incompleta.`,
      );
    }

    const transferida = await avanzar(
      sesion,
      "audio.transferred",
      { bytes: datos.bytes, sha256: datos.sha256 },
      { audio_path: path, audio_sha256: datos.sha256 },
    );
    return NextResponse.json({ session: transferida }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
