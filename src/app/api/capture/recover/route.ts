import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { recuperarInterrumpidas } from "@/lib/capture/repository";
import { requireApiSession } from "@/lib/session";

export const runtime = "nodejs";

const cuerpo = z.object({
  /** Minutos sin actividad a partir de los cuales se considera abandonada. */
  minutos: z.number().int().min(15).max(24 * 60).optional(),
});

/**
 * Cierra las capturas que se quedaron a medias.
 *
 * Hace falta porque el índice de captura activa tiene una consecuencia
 * deliberada: mientras una sesión no termine, su reunión no admite otra. Eso es
 * lo que impide pagar dos transcripciones del mismo audio, pero también
 * significa que una aplicación móvil que se cierra a mitad deja la reunión
 * bloqueada hasta que alguien lo resuelva. Esto es ese alguien.
 *
 * Dos decisiones que conviene conocer:
 *
 * - **Solo alcanza a la propia institución.** El barrido lo pide una persona
 *   autenticada, y no hay forma de que limpie capturas de otro centro.
 * - **Las que ya pidieron transcripción no se tocan.** `transcribing` significa
 *   que hay dinero gastado y un resultado que puede estar en camino; cerrarla
 *   lo perdería. Se enumeran para que alguien las mire.
 *
 * El umbral mínimo son quince minutos, y no es negociable desde el cliente por
 * debajo de eso: un valor pequeño convertiría esta ruta en una forma de matar
 * capturas vivas.
 */
export async function POST(request: Request) {
  try {
    const session = await requireApiSession();
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    if (session.profile.role !== "admin") {
      throw new ApiError(403, "El barrido de capturas interrumpidas es una acción de administración.");
    }
    await checkRateLimit(session, "capture-recover", 4);

    const { minutos } = await readJson(request, cuerpo);
    const resultado = await recuperarInterrumpidas(session.institution.id, minutos ?? 90);

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      // El barrido no es de una reunion concreta: recorre todas las de la institucion.
      meeting_id: null,
      action: "capture.recovered",
      metadata_json: {
        revisadas: resultado.revisadas,
        cerradas: resultado.cerradas.length,
        con_coste: resultado.conCoste.length,
      },
    });

    return NextResponse.json(resultado, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toErrorResponse(error);
  }
}
