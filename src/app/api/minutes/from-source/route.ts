import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { obtenerSesion } from "@/lib/capture/repository";
import { assertTransition } from "@/lib/meeting-state";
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
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const datos = await readJson(request, cuerpo);
    const meeting = await requireMeetingAccess(session, datos.meetingId);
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

    // **Protección contra duplicados.** Si ya hay un borrador abierto se
    // devuelve ese: un doble clic no debe dejar dos versiones compitiendo, y
    // crear una segunda sin avisar haría que la primera se perdiera de vista.
    const existente = await session.repository.getLatestMinutes(datos.meetingId);
    if (existente && existente.status === "draft") {
      return NextResponse.json(
        {
          minutes: existente,
          reused: true,
          aviso:
            "Esta reunión ya tiene un acta en borrador. Edítela en lugar de crear otra versión; " +
            "si quiere partir de cero, reábrala o rectifíquela según corresponda.",
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (existente && existente.status === "approved") {
      throw new ApiError(
        409,
        "Esta reunión ya tiene un acta aprobada. Use la rectificación para emitir una versión nueva.",
      );
    }

    // La evidencia: el audio al que el acta queda atada. Se comprueba que la
    // captura sea de esta reunión, porque una procedencia que apunta al audio
    // de otra reunión es peor que ninguna.
    let audioSha256: string | null = null;
    if (datos.captureSessionId) {
      const captura = await obtenerSesion(datos.captureSessionId);
      if (
        !captura ||
        captura.institution_id !== session.institution.id ||
        captura.meeting_id !== datos.meetingId
      ) {
        throw new ApiError(404, "La captura indicada no existe o no es de esta reunión.");
      }
      audioSha256 = captura.audio_sha256 ?? null;
    }

    const record = await session.repository.createMinutes({
      meeting_id: datos.meetingId,
      content: datos.content,
      generator: datos.sourceKind,
      // No hay modelo: no intervino ninguno, y dejarlo a `null` es la forma de
      // decirlo sin inventar un nombre.
      model: null,
    });

    await session.repository.createMinutesProvenance({
      minutes_id: record.id,
      source_kind: datos.sourceKind,
      source_capture_session_id: datos.captureSessionId ?? null,
      source_plaud_file_id: datos.plaudFileId ?? null,
      source_audio_sha256: audioSha256,
      source_text: datos.sourceText ?? null,
      authored_by: session.profile.id,
    });

    if (meeting.status === "processing") {
      assertTransition(meeting.status, "draft");
      await session.repository.updateMeeting(datos.meetingId, { status: "draft" });
    }

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: datos.meetingId,
      action: "minutes.created_from_source",
      metadata_json: {
        minutes_id: record.id,
        version: record.version,
        source_kind: datos.sourceKind,
        capture_session_id: datos.captureSessionId ?? null,
        plaud_file_id: datos.plaudFileId ?? null,
        audio_sha256: audioSha256,
        source_text_chars: datos.sourceText?.length ?? 0,
        // Se anota explícitamente que no hubo llamada pagada: es la diferencia
        // con el camino de IA y conviene que la auditoría lo diga.
        ia_consumida: false,
      },
    });

    return NextResponse.json(
      { minutes: record, reused: false },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
