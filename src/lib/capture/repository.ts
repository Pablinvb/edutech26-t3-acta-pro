import { randomUUID } from "node:crypto";

import { ApiError } from "@/lib/api/error";
import { exigirTransicion, type CaptureState } from "@/lib/capture/state";
import {
  ESTADO_TRAS_EVENTO,
  validarEvento,
  type CaptureEventName,
} from "@/lib/capture/events";
import type { FuenteCaptura } from "@/lib/transcription/sources";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Acceso a las sesiones de captura.
 *
 * No pasa por `Repository`, y es deliberado: `capture_sessions` no tiene
 * escritura desde el navegador ni desde la sesión del usuario —está revocada en
 * Postgres—, así que todo lo de aquí usa el cliente de servicio, igual que
 * `recovery_uploads`. Añadirlo a la interfaz general obligaría a inventar una
 * implementación de demostración para algo que solo existe con base real.
 *
 * La autoridad sigue estando en la base. Las comprobaciones de esta capa son
 * la primera línea, no la única: el disparador `protect_capture_state` rechaza
 * la transición igualmente, y el índice `capture_sessions_activa` rechaza la
 * segunda sesión igualmente. Si alguna vez discrepan, la base gana.
 */

export interface CaptureSession {
  id: string;
  meeting_id: string;
  institution_id: string;
  actor_id: string;
  source: FuenteCaptura;
  state: CaptureState;
  device_model: string | null;
  idempotency_key: string;
  audio_path: string | null;
  audio_sha256: string | null;
  provider: "plaud" | "deepgram" | "simulado" | null;
  provider_transcription_id: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaptureEvent {
  id: string;
  session_id: string;
  event: CaptureEventName;
  state: CaptureState;
  payload: Record<string, unknown>;
  created_at: string;
}

const CAMPOS =
  "id,meeting_id,institution_id,actor_id,source,state,device_model,idempotency_key," +
  "audio_path,audio_sha256,provider,provider_transcription_id,failure_reason,created_at,updated_at";

/** El bucket privado que ya usa la recuperación de audio. No se crea otro. */
export const BUCKET_AUDIO = "acta-audio-recovery";

function db() {
  return createSupabaseAdminClient();
}

export interface NuevaSesion {
  meetingId: string;
  institutionId: string;
  actorId: string;
  source: FuenteCaptura;
  idempotencyKey: string;
}

/**
 * Abre una sesión de captura, o devuelve la que ya se abrió con esa misma clave.
 *
 * El segundo caso no es un error: la aplicación móvil reintenta cuando se le
 * cae la red, y lo correcto ante un reintento es entregar la misma sesión, no
 * abrir otra. `creada` distingue los dos casos para quien necesite saberlo.
 */
export async function abrirSesion(
  entrada: NuevaSesion,
): Promise<{ sesion: CaptureSession; creada: boolean }> {
  const insercion = await db()
    .from("capture_sessions")
    .insert({
      id: randomUUID(),
      meeting_id: entrada.meetingId,
      institution_id: entrada.institutionId,
      actor_id: entrada.actorId,
      source: entrada.source,
      idempotency_key: entrada.idempotencyKey,
    })
    .select(CAMPOS)
    .maybeSingle();

  if (!insercion.error) {
    if (!insercion.data) throw new ApiError(503, "No se pudo abrir la sesión de captura.");
    return { sesion: insercion.data as unknown as CaptureSession, creada: true };
  }

  if (insercion.error.code !== "23505") {
    throw new ApiError(503, "No se pudo abrir la sesión de captura.");
  }

  // Hay dos restricciones únicas y significan cosas distintas. Confundirlas
  // sería devolver «ya hay una captura en curso» ante un simple reintento, o
  // peor, reutilizar la sesión de otra captura como si fuera este reintento.
  if (insercion.error.message.includes("capture_sessions_activa")) {
    throw new ApiError(
      409,
      "Esta reunión ya tiene una captura sin terminar. Recupérela o cancélela antes de abrir otra.",
    );
  }

  const existente = await db()
    .from("capture_sessions")
    .select(CAMPOS)
    .eq("meeting_id", entrada.meetingId)
    .eq("idempotency_key", entrada.idempotencyKey)
    .maybeSingle();

  if (existente.error || !existente.data) {
    throw new ApiError(503, "No se pudo recuperar la sesión de captura.");
  }
  return { sesion: existente.data as unknown as CaptureSession, creada: false };
}

export async function obtenerSesion(id: string): Promise<CaptureSession | null> {
  const { data, error } = await db().from("capture_sessions").select(CAMPOS).eq("id", id).maybeSingle();
  if (error) throw new ApiError(503, "No se pudo consultar la sesión de captura.");
  return (data as unknown as CaptureSession | null) ?? null;
}

/** La captura sin terminar de una reunión, si la hay. Hay como máximo una. */
export async function sesionActiva(meetingId: string): Promise<CaptureSession | null> {
  const { data, error } = await db()
    .from("capture_sessions")
    .select(CAMPOS)
    .eq("meeting_id", meetingId)
    .not("state", "in", "(completed,failed)")
    .maybeSingle();
  if (error) throw new ApiError(503, "No se pudo consultar la captura en curso.");
  return (data as unknown as CaptureSession | null) ?? null;
}

type Campos = Partial<
  Pick<
    CaptureSession,
    "device_model" | "audio_path" | "audio_sha256" | "provider" | "provider_transcription_id" | "failure_reason"
  >
>;

/**
 * Lleva la sesión al estado indicado y, en el mismo movimiento, registra el
 * evento que lo explica.
 *
 * El evento y el estado van juntos a propósito: un historial al que le falta el
 * paso que provocó el cambio no sirve para reconstruir qué pasó, que es lo
 * único para lo que existe.
 */
export async function avanzar(
  sesion: CaptureSession,
  evento: CaptureEventName,
  datos: Record<string, unknown> = {},
  campos: Campos = {},
): Promise<CaptureSession> {
  const destino = ESTADO_TRAS_EVENTO[evento];
  exigirTransicion(sesion.state, destino);

  const eventoId = randomUUID();
  // Se valida antes de escribir nada. Un evento mal formado que ya está
  // guardado es un problema de todos los que vengan después.
  validarEvento({
    id: eventoId,
    sesion_id: sesion.id,
    meeting_id: sesion.meeting_id,
    institution_id: sesion.institution_id,
    ocurrido_en: new Date().toISOString(),
    estado: destino,
    evento,
    ...datos,
  });

  const actualizada = await db()
    .from("capture_sessions")
    .update({ state: destino, ...campos })
    .eq("id", sesion.id)
    // Sin esto, dos peticiones simultáneas podrían aplicar la misma transición
    // dos veces: la segunda partiría de un estado que ya cambió.
    .eq("state", sesion.state)
    .select(CAMPOS)
    .maybeSingle();

  if (actualizada.error || !actualizada.data) {
    throw new ApiError(409, "La sesión de captura cambió de estado mientras se procesaba.");
  }

  const registro = await db().from("capture_events").insert({
    id: eventoId,
    session_id: sesion.id,
    institution_id: sesion.institution_id,
    event: evento,
    state: destino,
    payload: datos,
  });
  if (registro.error) throw new ApiError(503, "No se pudo registrar el evento de captura.");

  return actualizada.data as unknown as CaptureSession;
}

/**
 * Marca la sesión como fallida con un motivo legible.
 *
 * No recibe el error crudo del proveedor: puede traer fragmentos de lo que se
 * dijo en la reunión. Quien llame debe traducirlo antes, y aquí se recorta por
 * si no lo hizo.
 */
export async function marcarFallida(
  sesion: CaptureSession,
  proveedor: "plaud" | "deepgram" | "simulado",
  motivo: string,
): Promise<CaptureSession> {
  const recortado = motivo.slice(0, 200);
  return avanzar(sesion, "transcription.failed", { proveedor, motivo: recortado }, {
    failure_reason: recortado,
  });
}

/**
 * Cierra una sesión **sin emitir evento**, y conviene explicar por qué.
 *
 * Los siete eventos del contrato describen lo que hace el dispositivo y el
 * proveedor de transcripción. Ninguno describe «alguien canceló» ni «esto
 * llevaba horas abandonado». El único fallo que contemplan es
 * `transcription.failed`, y emitirlo por una cancelación diría que falló una
 * transcripción que nunca se pidió: una mentira en el historial que luego
 * alguien leería como un problema del proveedor.
 *
 * Así que la frontera queda donde corresponde. `capture_events` es lo que pasó
 * con el aparato y la transcripción; las acciones de las personas van a
 * `audit_logs`, que es donde ya vive el resto de lo que hace un docente, y el
 * motivo queda en `failure_reason` para que la pantalla lo pueda enseñar.
 *
 * Se va a `failed` y no a `disconnected` porque `disconnected` **no** está
 * excluido del índice de captura activa: dejarla ahí mantendría la reunión
 * bloqueada, que es justo lo contrario de cancelar.
 */
export async function cerrarSinEvento(
  sesion: CaptureSession,
  motivo: string,
): Promise<CaptureSession> {
  return cambiarSinEvento(sesion, "failed", { failure_reason: motivo.slice(0, 200) });
}

/**
 * Cambia de estado sin emitir evento, para los pasos que el contrato no
 * describe: empezar a emparejar, cancelar, cerrar lo abandonado.
 *
 * Sigue pasando por `exigirTransicion` y por el disparador de la base, de modo
 * que «sin evento» no significa «sin reglas». Lo único que no deja es un rastro
 * en `capture_events`, porque no hay evento honesto que dejar.
 */
export async function cambiarSinEvento(
  sesion: CaptureSession,
  destino: CaptureState,
  campos: Campos = {},
): Promise<CaptureSession> {
  exigirTransicion(sesion.state, destino);

  const { data, error } = await db()
    .from("capture_sessions")
    .update({ state: destino, ...campos })
    .eq("id", sesion.id)
    // Igual que en `avanzar`: sin esto, dos peticiones simultáneas aplicarían
    // el cambio dos veces partiendo de un estado que ya cambió.
    .eq("state", sesion.state)
    .select(CAMPOS)
    .maybeSingle();
  if (error || !data) {
    throw new ApiError(409, "La sesión de captura no admite ese cambio en su estado actual.");
  }
  return data as unknown as CaptureSession;
}

/**
 * Cancela una captura.
 *
 * Se niega cuando ya se pidió la transcripción: eso cuesta dinero y el
 * resultado puede estar en camino. Cancelar ahí tiraría algo ya pagado.
 */
export async function cancelarSesion(sesion: CaptureSession): Promise<CaptureSession> {
  if (sesion.state === "transcribing") {
    throw new ApiError(
      409,
      "La transcripción ya se solicitó y no se puede cancelar. Espere el resultado.",
    );
  }
  return cerrarSinEvento(sesion, "Cancelada por la persona que la abrió.");
}

export async function listarEventos(sessionId: string): Promise<CaptureEvent[]> {
  const { data, error } = await db()
    .from("capture_events")
    .select("id,session_id,event,state,payload,created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  if (error) throw new ApiError(503, "No se pudo consultar el historial de la captura.");
  return (data ?? []) as unknown as CaptureEvent[];
}

/**
 * Minutos de inactividad tras los cuales una captura **que está grabando** se
 * considera abandonada.
 *
 * ## El fallo que esto arregla
 *
 * `updated_at` lo reescribe el disparador en **todo** UPDATE, y durante una
 * grabación no hay ningún UPDATE: la sesión entra en `recording` y no vuelve a
 * tocarse hasta que alguien la detiene. Así que su `updated_at` se queda clavado
 * en el instante en que empezó a grabar.
 *
 * Con un umbral único de noventa minutos, el barrido habría cerrado como
 * «abandonada» **una grabación de dos horas que seguía en curso**, y habría
 * tirado la reunión entera. No es hipotético: la documentación de PLAUD declara
 * cinco horas de grabación máxima por archivo, de modo que el caso cabe dentro
 * de lo que el aparato admite.
 *
 * Ocho horas deja margen sobre esas cinco. Pasado eso, lo más probable es que la
 * aplicación móvil se cerró y nadie va a detener nada.
 *
 * La alternativa habría sido un latido que fuera tocando la fila cada pocos
 * minutos. Se descartó: añade escrituras constantes y una vía nueva por la que
 * un cliente podría mantener viva una sesión indefinidamente, y lo que resuelve
 * lo resuelve igual un umbral honesto.
 */
export const MINUTOS_GRABANDO = 8 * 60;

/** Para el resto de estados. Una reunión escolar con su transferencia cabe. */
export const MINUTOS_POR_DEFECTO = 90;

/**
 * Sesiones que se quedaron a medias.
 *
 * Una captura abandonada bloquea su reunión, porque el índice único no deja
 * abrir otra mientras esta no termine. Esa consecuencia es deliberada —evita
 * pagar dos transcripciones del mismo audio— pero necesita quien la resuelva,
 * y esto es ese quien.
 *
 * El umbral depende del estado, por lo explicado en `MINUTOS_GRABANDO`.
 */
export async function sesionesInterrumpidas(
  institutionId: string,
  minutos = MINUTOS_POR_DEFECTO,
  minutosGrabando = MINUTOS_GRABANDO,
): Promise<CaptureSession[]> {
  const limite = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const { data, error } = await db()
    .from("capture_sessions")
    .select(CAMPOS)
    // El filtro por institución es obligatorio y no tiene valor por omisión a
    // propósito. Esto corre con el rol de servicio, que no tiene RLS encima:
    // si el filtro se olvidara, un barrido pedido por un centro cerraría las
    // capturas de todos los demás.
    .eq("institution_id", institutionId)
    .not("state", "in", "(completed,failed)")
    // Dos umbrales en una sola consulta: el largo solo para `recording`.
    .or(
      `and(state.eq.recording,updated_at.lt.${limite(Math.max(minutos, minutosGrabando))}),` +
        `and(state.neq.recording,updated_at.lt.${limite(minutos)})`,
    )
    .order("updated_at", { ascending: true })
    .limit(50);
  if (error) throw new ApiError(503, "No se pudieron consultar las capturas interrumpidas.");
  return (data ?? []) as unknown as CaptureSession[];
}

/**
 * Cierra las capturas abandonadas para liberar sus reuniones.
 *
 * Cada una se intenta por separado: una que no se pueda cerrar no debe impedir
 * cerrar las demás.
 */
export async function recuperarInterrumpidas(
  institutionId: string,
  minutos = MINUTOS_POR_DEFECTO,
  minutosGrabando = MINUTOS_GRABANDO,
): Promise<{
  revisadas: number;
  cerradas: string[];
  conCoste: string[];
}> {
  const sesiones = await sesionesInterrumpidas(institutionId, minutos, minutosGrabando);
  const cerradas: string[] = [];
  const conCoste: string[] = [];

  for (const sesion of sesiones) {
    // `transcribing` significa que ya se pidió la transcripción, y eso cuesta
    // dinero. Cerrarla aquí perdería el resultado de algo ya pagado, así que se
    // enumera para que alguien la mire, no se tira.
    if (sesion.state === "transcribing") {
      conCoste.push(sesion.id);
      continue;
    }
    try {
      // Sin evento, por lo mismo que la cancelación: ninguno de los siete
      // describe «esto llevaba horas abandonado».
      await cerrarSinEvento(sesion, "Captura interrumpida sin actividad.");
      cerradas.push(sesion.id);
    } catch {
      // Se omite el identificador en el registro: ya va en el resultado.
      console.error("[acta-pro] no se pudo cerrar una captura interrumpida");
    }
  }

  return { revisadas: sesiones.length, cerradas, conCoste };
}
