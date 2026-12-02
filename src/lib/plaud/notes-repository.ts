import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Lectura del contenido de PLAUD de una reunión.
 *
 * ## Por qué todo pasa por funciones de Postgres
 *
 * Porque el texto no está en `public`. La transcripción literal de una reunión
 * directiva puede contener —y en la que motivó esto contiene— la conversación
 * sobre la salud de menores con nombre y apellido. Vive en `acta_private`, que
 * PostgREST no expone, y se lee por funciones que comprueban que quien pregunta
 * es el docente responsable y **auditan la consulta**.
 *
 * De ahí que aquí no haya ni un `from("plaud_transcript_segments")`: no se
 * puede, y es a propósito.
 */

export interface MetadatosPlaud {
  id: string;
  meeting_id: string;
  plaud_file_id: string;
  capture_session_id: string | null;
  recording_title: string | null;
  recorded_at: string | null;
  duration_seconds: number | null;
  device_serial: string | null;
  segment_count: number;
  speaker_count: number;
  outline_count: number;
  summary_section_count: number;
  summary_task_count: number;
  summary_sha256: string | null;
  transcript_sha256: string | null;
  outline_sha256: string | null;
  audio_sha256: string | null;
  imported_by: string;
  imported_at: string;
}

export interface IntervencionGuardada {
  ordinal: number;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string;
  text: string;
  /** Total de intervenciones que cumplen el filtro, para poder paginar. */
  total: number;
}

export interface VozDetectada {
  speaker_label: string;
  intervenciones: number;
  primeros_segundos: number;
}

export interface BloqueGuardado {
  ordinal: number;
  start_seconds: number;
  end_seconds: number;
  title: string;
}

export interface CorrespondenciaVoz {
  speaker_label: string;
  /** Nulo = «Hablante no identificado». Es una respuesta válida. */
  participant_id: string | null;
  confirmed_by: string;
  confirmed_at: string;
}

/** Los metadatos, que no son sensibles: recuentos, títulos y huellas. */
export async function metadatosPlaud(
  db: SupabaseClient,
  meetingId: string,
): Promise<MetadatosPlaud | null> {
  const { data, error } = await db
    .from("plaud_recording_notes")
    .select("*")
    .eq("meeting_id", meetingId)
    .order("imported_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // Un entorno sin la migración aplicada no es un error: simplemente no hay
  // contenido de PLAUD y la pantalla lo dirá.
  if (error?.code === "PGRST205" || error?.code === "42P01") return null;
  if (error) throw new Error("No se pudieron leer los metadatos de PLAUD.");
  return (data as MetadatosPlaud) ?? null;
}

/**
 * Las intervenciones, paginadas, con búsqueda por texto y filtro por voz.
 *
 * Devuelve lista vacía cuando no hay importación: la pantalla distingue ese
 * caso por los metadatos, no por este resultado.
 */
export async function intervencionesGuardadas(
  db: SupabaseClient,
  meetingId: string,
  opciones: { buscar?: string; interlocutor?: string; limite?: number; desplazamiento?: number } = {},
): Promise<IntervencionGuardada[]> {
  const { data, error } = await db.rpc("leer_intervenciones_plaud", {
    p_meeting: meetingId,
    p_buscar: opciones.buscar?.trim() || null,
    p_interlocutor: opciones.interlocutor || null,
    p_limite: opciones.limite ?? 100,
    p_desplazamiento: opciones.desplazamiento ?? 0,
  });
  if (error) {
    if (error.code === "23514") return [];
    throw new Error("No se pudieron leer las intervenciones de PLAUD.");
  }
  return (data ?? []).map((fila: Record<string, unknown>) => ({
    ordinal: Number(fila.ordinal),
    start_seconds: Number(fila.start_seconds),
    end_seconds: Number(fila.end_seconds),
    speaker_label: String(fila.speaker_label),
    text: String(fila.text),
    total: Number(fila.total),
  }));
}

/** Las voces que PLAUD distinguió, con cuánto habló cada una. */
export async function vocesDetectadas(
  db: SupabaseClient,
  meetingId: string,
): Promise<VozDetectada[]> {
  const { data, error } = await db.rpc("leer_voces_plaud", { p_meeting: meetingId });
  if (error) {
    if (error.code === "23514") return [];
    throw new Error("No se pudieron leer las voces detectadas.");
  }
  return (data ?? []).map((fila: Record<string, unknown>) => ({
    speaker_label: String(fila.speaker_label),
    intervenciones: Number(fila.intervenciones),
    primeros_segundos: Number(fila.primeros_segundos),
  }));
}

/** Los bloques temáticos, para navegar una grabación de más de dos horas. */
export async function bloquesGuardados(
  db: SupabaseClient,
  meetingId: string,
): Promise<BloqueGuardado[]> {
  const { data, error } = await db.rpc("leer_esquema_plaud", { p_meeting: meetingId });
  if (error) {
    if (error.code === "23514") return [];
    throw new Error("No se pudo leer el esquema temático.");
  }
  return (data ?? []) as BloqueGuardado[];
}

/**
 * El resumen de PLAUD, en crudo.
 *
 * Cada llamada queda auditada, así que no se pide «por si acaso»: la pantalla
 * lo carga cuando la persona abre el apartado del resumen.
 */
export async function resumenGuardado(
  db: SupabaseClient,
  meetingId: string,
): Promise<string | null> {
  const { data, error } = await db.rpc("leer_resumen_plaud", { p_meeting: meetingId });
  if (error) {
    if (error.code === "23514") return null;
    if (error.code === "42501") throw new Error("No autorizado para consultar el resumen de PLAUD.");
    throw new Error("No se pudo leer el resumen de PLAUD.");
  }
  return (data as string) ?? null;
}

/** Las correspondencias de voz ya confirmadas por la persona. */
export async function correspondenciasVoz(
  db: SupabaseClient,
  notesId: string,
): Promise<CorrespondenciaVoz[]> {
  const { data, error } = await db
    .from("plaud_speaker_map")
    .select("speaker_label,participant_id,confirmed_by,confirmed_at")
    .eq("notes_id", notesId);
  if (error?.code === "PGRST205" || error?.code === "42P01") return [];
  if (error) throw new Error("No se pudieron leer las correspondencias de voz.");
  return (data ?? []) as CorrespondenciaVoz[];
}
