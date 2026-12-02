import { createHash } from "node:crypto";

import { NextResponse } from "next/server";
import { z } from "zod";

import { ApiError, checkRateLimit, readJson, toErrorResponse } from "@/lib/api/http";
import { obtenerSesion } from "@/lib/capture/repository";
import {
  analizarResumen,
  bloquesDelEsquema,
  interlocutoresDe,
  intervencionesDePlaud,
  resumenDelJson,
} from "@/lib/plaud/resumen";
import { requireApiSession, requireMeetingAccess } from "@/lib/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * El agente deposita aquí el contenido que PLAUD ya tiene hecho de una
 * grabación: su resumen, su transcripción diarizada y su esquema temático.
 *
 * ## Por qué esta ruta existe
 *
 * Porque la diarización de Deepgram puede fallar, y en la reunión que motivó
 * esto falló del todo: cinco intervenciones y dos voces para 134 minutos con
 * nueve personas. PLAUD, sobre el mismo audio, tiene 1396 intervenciones y
 * diez voces, hechas en el dispositivo y sin coste nuevo.
 *
 * ## Lo que hace con el contenido
 *
 * Lo analiza en el servidor y lo guarda **separado por sensibilidad**: los
 * recuentos y las huellas en `plaud_recording_notes`, que la institución puede
 * consultar, y el texto en `acta_private`, que PostgREST no expone y que solo
 * se lee por funciones que auditan cada consulta. La razón es concreta: esta
 * transcripción contiene la conversación sobre la salud de menores con nombre y
 * apellido.
 *
 * **No toca `transcript_segments`.** Los segmentos de Deepgram son la evidencia
 * original y siguen intactos, con su propia procedencia.
 *
 * Es idempotente por reunión y archivo: reimportar actualiza en lugar de
 * duplicar, y rehace las intervenciones en una transacción para que nunca
 * queden a medias.
 */

const cuerpo = z.object({
  meetingId: z.uuid(),
  fileId: z.string().regex(/^f_[a-f0-9]{32}$/),
  /** La captura de ACTA PRO con el audio, para atar la evidencia. */
  captureSessionId: z.uuid().optional(),
  /** Metadatos que `plaud file` devuelve. */
  title: z.string().trim().max(300).optional(),
  recordedAt: z.string().datetime().optional(),
  durationSeconds: z.number().int().positive().max(86_400).optional(),
  deviceSerial: z.string().trim().max(64).optional(),
  /** El resumen ya extraído, si quien llama lo trae así. */
  summaryText: z.string().max(400_000).optional(),
  /**
   * La salida cruda de `plaud summary --json`.
   *
   * Se admite y se analiza **aquí** para que el agente no tenga que conocer la
   * forma de la respuesta de PLAUD: si cambia, cambia en un solo sitio.
   */
  summaryJson: z.string().max(1_000_000).optional(),
  /** La transcripción pulida, con sus marcas de tiempo y voces. */
  transcriptText: z.string().max(4_000_000).optional(),
  /** El esquema temático. */
  outlineText: z.string().max(200_000).optional(),
});

const huella = (texto: string | undefined) =>
  texto ? createHash("sha256").update(texto).digest("hex") : null;

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    if (session.mode !== "supabase") {
      throw new ApiError(403, "Se requiere una sesión docente con base de datos real.");
    }
    const datos = await readJson(request, cuerpo);
    const meeting = await requireMeetingAccess(session, datos.meetingId);
    await checkRateLimit(session, "plaud-notes-import", 30);

    if (!datos.summaryText && !datos.summaryJson && !datos.transcriptText && !datos.outlineText) {
      throw new ApiError(422, "No se recibió ninguna pieza de contenido que importar.");
    }

    // El resumen puede llegar ya extraído o como la salida cruda del CLI.
    const notaDelJson = datos.summaryJson ? resumenDelJson(datos.summaryJson) : null;
    const textoResumen = datos.summaryText ?? notaDelJson?.texto ?? undefined;
    if (datos.summaryJson && !notaDelJson) {
      throw new ApiError(
        422,
        "La salida de PLAUD no contiene ninguna nota de resumen legible. " +
          "No se guarda nada antes que guardar algo que no se pudo leer.",
      );
    }

    // La evidencia: el audio al que esto corresponde. Se comprueba que la
    // captura sea de esta reunión, porque atar un resumen al audio de otra
    // reunión falsearía la procedencia.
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

    // El análisis vive en el servidor, no en el agente: así una versión vieja
    // del agente no puede depositar una estructura que el servidor no entienda.
    const intervenciones = datos.transcriptText ? intervencionesDePlaud(datos.transcriptText) : [];
    const bloques = datos.outlineText ? bloquesDelEsquema(datos.outlineText) : [];
    const resumen = textoResumen ? analizarResumen(textoResumen) : null;
    const voces = interlocutoresDe(intervenciones);

    if (datos.transcriptText && intervenciones.length === 0) {
      throw new ApiError(
        422,
        "La transcripción recibida no contiene intervenciones reconocibles. " +
          "No se guarda nada antes que guardar algo que no se pudo leer.",
      );
    }

    const db = createSupabaseAdminClient();

    const fila = {
      institution_id: session.institution.id,
      meeting_id: datos.meetingId,
      teacher_id: meeting.teacher_id,
      plaud_file_id: datos.fileId,
      capture_session_id: datos.captureSessionId ?? null,
      recording_title: datos.title ?? null,
      recorded_at: datos.recordedAt ?? null,
      duration_seconds: datos.durationSeconds ?? null,
      device_serial: datos.deviceSerial ?? null,
      segment_count: intervenciones.length,
      speaker_count: voces.length,
      outline_count: bloques.length,
      summary_section_count: resumen?.secciones.length ?? 0,
      summary_task_count: resumen?.tareas.length ?? 0,
      summary_sha256: huella(textoResumen),
      transcript_sha256: huella(datos.transcriptText),
      outline_sha256: huella(datos.outlineText),
      audio_sha256: audioSha256,
      imported_by: session.profile.id,
      imported_at: new Date().toISOString(),
    };

    // Idempotente: la clave única es (reunión, archivo), de modo que reimportar
    // actualiza los recuentos y las huellas en lugar de abrir una segunda fila.
    const guardada = await db
      .from("plaud_recording_notes")
      .upsert(fila, { onConflict: "meeting_id,plaud_file_id" })
      .select("id")
      .single();
    if (guardada.error || !guardada.data) {
      throw new ApiError(503, "No se pudo registrar la importación de PLAUD.");
    }
    const notesId = guardada.data.id as string;

    const contenido = await db.rpc("guardar_contenido_plaud", {
      p_notes: notesId,
      p_summary: textoResumen ?? null,
      p_transcript: datos.transcriptText ?? null,
      p_outline: datos.outlineText ?? null,
      p_segments: intervenciones.map((i, indice) => ({
        ordinal: indice + 1,
        start_seconds: i.inicioSegundos,
        end_seconds: i.finSegundos,
        speaker_label: i.interlocutor,
        text: i.texto,
      })),
      p_blocks: bloques.map((b, indice) => ({
        ordinal: indice + 1,
        start_seconds: b.inicioSegundos,
        end_seconds: b.finSegundos,
        title: b.titulo,
      })),
    });
    if (contenido.error) {
      throw new ApiError(503, "No se pudo guardar el contenido de PLAUD: " + contenido.error.message);
    }

    await session.repository.appendAudit({
      institution_id: session.institution.id,
      actor_id: session.profile.id,
      meeting_id: datos.meetingId,
      action: "plaud.notes_imported",
      metadata_json: {
        notes_id: notesId,
        plaud_file_id: datos.fileId,
        capture_session_id: datos.captureSessionId ?? null,
        audio_sha256: audioSha256,
        intervenciones: intervenciones.length,
        voces: voces.length,
        bloques: bloques.length,
        secciones: resumen?.secciones.length ?? 0,
        tareas: resumen?.tareas.length ?? 0,
        summary_sha256: fila.summary_sha256,
        transcript_sha256: fila.transcript_sha256,
        // El contenido no se registra en la auditoría: contiene datos de salud.
        contenido_registrado: false,
      },
    });

    return NextResponse.json(
      {
        notesId,
        intervenciones: intervenciones.length,
        voces,
        bloques: bloques.length,
        secciones: resumen?.secciones.length ?? 0,
        tareas: resumen?.tareas.length ?? 0,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
