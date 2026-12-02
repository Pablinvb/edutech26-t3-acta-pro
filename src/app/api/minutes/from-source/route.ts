import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { RepositoryRuleError, SupabaseRepository } from "@/lib/data/supabase-repository";
import { MinutesSchema } from "@/lib/schemas/minutes";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";

export const runtime = "nodejs";

/**
 * Crea un acta **sin llamar a la IA**: desde el resumen de PLAUD o redactada a
 * mano.
 *
 * ## Por qué esta ruta existe
 *
 * Hasta ahora toda acta nacía de `/api/minutes/generate`, que exige
 * intervenciones transcritas y llama al proveedor. Cuando la diarización falla
 * eso deja sin salida: en la reunión que motivó esta ruta, Deepgram atribuyó
 * 134 minutos a una sola voz habiendo nueve personas presentes, de modo que el
 * borrador automático habría puesto en boca de una persona lo que dijeron
 * nueve.
 *
 * La única alternativa era pagar un borrador para descartarlo y sustituir su
 * contenido, lo que además dejaba el expediente afirmando que lo escribió una
 * IA. Esta ruta hace legítimo el camino honesto.
 *
 * ## Lo que **no** hace
 *
 * No toca el audio ni la transcripción: siguen ahí como evidencias
 * independientes, y el acta queda atada a ellas por la huella del audio. No
 * atribuye intervenciones a nadie. Y no finge una procedencia: el acta nace con
 * `generator` igual a su origen real, que es lo que el PDF declara.
 *
 * El resto del recorrido es el de siempre: borrador → revisión → aprobación →
 * firmas → PDF, con las mismas guardas de estado y las mismas firmas exigidas.
 */

const cuerpo = z.object({
  meetingId: z.uuid(),
  sourceKind: z.enum(["resumen_plaud", "redaccion_humana"]),
  content: MinutesSchema,
  /**
   * El texto de partida. Obligatorio para `resumen_plaud`: sin él no se puede
   * comprobar de dónde salió lo que el acta dice.
   */
  sourceText: z.string().trim().min(1).max(200_000).optional(),
  /** La captura de la que proviene el audio, para atar el acta a su evidencia. */
  captureSessionId: z.uuid().optional(),
  /** El archivo en la cuenta de PLAUD, para poder volver al original. */
  plaudFileId: z.string().regex(/^f_[a-f0-9]{32}$/).optional(),
});

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase" || !(session.repository instanceof SupabaseRepository)) {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const datos = await readJson(request, cuerpo);
    const meeting = await requireMeetingAccess(session, datos.meetingId);
    if (meeting.teacher_id !== session.profile.id) throw new ApiError(403,"Solo la persona responsable puede crear el acta.");
    await checkRateLimit(session, "minutes-from-source", 20);

    if (datos.sourceKind === "resumen_plaud" && !datos.sourceText) {
      throw new ApiError(
        422,
        "Un acta elaborada desde el resumen de PLAUD necesita ese resumen: se conserva como evidencia.",
      );
    }

    // Las mismas puertas de estado que el camino con IA. Esta ruta añade un
    // origen, no un atajo que se salte el flujo.
    if (!["processing", "draft"].includes(meeting.status)) {
      throw new ApiError(
        409,
        "La reunión no está lista para redactar el acta. Estado actual: " + meeting.status,
      );
    }

    const result = await session.repository.createMinutesFromSource({ ...datos, actorId: session.profile.id });
    const minutes = await session.repository.getMinutes(result.id);
    if (!minutes) throw new ApiError(503, "No se pudo leer el borrador guardado.");
    return NextResponse.json({ minutes, reused: result.reused }, {
      status: result.reused ? 200 : 201, headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RepositoryRuleError && error.code === "23514") {
      return toErrorResponse(new ApiError(409, "Revise el estado del acta y su captura de origen."));
    }
    return toErrorResponse(error);
  }
}
