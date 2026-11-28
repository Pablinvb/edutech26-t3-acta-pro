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
  /**
   * Ultima vez que la aplicacion de captura dijo que seguia viva.
   *
   * `null` significa **nunca lo dijo**, no "hace mucho". La diferencia
   * importa: una sesion que no informa conserva el umbral generoso, porque
   * el grabador del navegador no informa y ACTA PRO Connect todavia no
   * existe.
   */
  last_seen_at: string | null;
  /** `false` con `provider` puesto = se pidio y no se sabe si salio bien. */
  provider_confirmed: boolean;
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
  "audio_path,audio_sha256,provider,provider_transcription_id,failure_reason," +
  "last_seen_at,provider_confirmed,created_at,updated_at";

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
    | "device_model"
    | "audio_path"
    | "audio_sha256"
    | "provider"
    | "provider_transcription_id"
    | "provider_confirmed"
    | "failure_reason"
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
    .eq("updated_at", sesion.updated_at)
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

export const MINUTOS_GRABANDO = 8 * 60;
export const MINUTOS_POR_DEFECTO = 90;
export const MINUTOS_SIN_LATIDO = 15;

export async function sesionesInterrumpidas(
  institutionId: string,
  minutos = MINUTOS_POR_DEFECTO,
  minutosGrabando = MINUTOS_GRABANDO,
  minutosSinLatido = MINUTOS_SIN_LATIDO,
): Promise<CaptureSession[]> {
  const limite = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const ciegoGrabando = limite(Math.max(minutos, minutosGrabando));
  const ciegoResto = limite(minutos);

  const candidatas = () => db().from("capture_sessions").select(CAMPOS)
    .eq("institution_id", institutionId)
    .order("updated_at", { ascending: true }).limit(50);
  const inactivas = [
    `and(last_seen_at.not.is.null,updated_at.lt.${limite(minutosSinLatido)})`,
    `and(last_seen_at.is.null,updated_at.lt.${ciegoResto})`,
  ].join(",");
  // Las filas que requieren revisión pueden seguir abiertas durante días.
  // Un lote separado evita que oculten las siguientes sesiones que sí se pueden cerrar.
  const lotes = await Promise.all([
    candidatas().in("state", ["disconnected", "connecting", "connected", "transferring"]).or(inactivas),
    candidatas().eq("state", "transcribing").or(inactivas),
    candidatas().eq("state", "recording").lt("updated_at", ciegoGrabando),
  ]);
  if (lotes.some(lote => lote.error)) throw new ApiError(503, "No se pudieron consultar las capturas interrumpidas.");
  return lotes.flatMap(lote => lote.data ?? []) as unknown as CaptureSession[];
}

/**
 * Reserva el proveedor **antes** de llamarlo.
 *
 * ## El agujero que esto cierra
 *
 * La version anterior llamaba al proveedor y despues anotaba que lo habia
 * llamado. Si el proveedor acepta el trabajo y la respuesta se pierde -se cae
 * la red, se agota el plazo de la funcion, se cierra el navegador-, la sesion
 * se queda sin `provider` y un reintento vuelve a pedir: **dos trabajos y dos
 * cargos por el mismo audio**.
 *
 * Reservar primero invierte el riesgo, y hacia el lado correcto. El peor caso
 * pasa a ser una sesion reservada y sin confirmar, que significa "puede haber
 * un cargo hecho y no lo sabemos". Eso se puede mirar; un cobro doble, no se
 * puede deshacer.
 *
 * La reserva es condicional: si otra peticion llego primero, este UPDATE no
 * encuentra fila y se sabe que no hay que llamar. Es lo que sostiene el caso de
 * dos clics simultaneos.
 */
export async function reservarProveedor(
  sesion: CaptureSession,
  proveedor: "plaud" | "deepgram" | "simulado",
): Promise<CaptureSession> {
  const { data, error } = await db()
    .from("capture_sessions")
    .update({ provider: proveedor, provider_confirmed: false })
    .eq("id", sesion.id)
    .eq("state", "transcribing")
    // Solo si nadie lo reservo antes. El disparador ademas impide cambiarlo
    // una vez puesto, de modo que esto no depende solo de la aplicacion.
    .is("provider", null)
    .select(CAMPOS)
    .maybeSingle();

  if (error) throw new ApiError(503, "No se pudo reservar el proveedor de transcripcion.");
  if (!data) {
    throw new ApiError(
      409,
      "Otra solicitud reservo ya el proveedor para esta captura. Consulte el progreso en lugar de volver a pedirla.",
    );
  }
  return data as unknown as CaptureSession;
}

/**
 * Confirma que la llamada al proveedor salio bien.
 *
 * Mientras no se confirme, la sesion dice "lo pedi y no se si llego", que es la
 * verdad. Confirmarla es lo que permite distinguir despues un cargo seguro de
 * uno dudoso.
 */
export async function confirmarProveedor(
  sesion: CaptureSession,
  referencia: string | null,
): Promise<CaptureSession> {
  const { data, error } = await db()
    .from("capture_sessions")
    .update({ provider_confirmed: true, provider_transcription_id: referencia })
    .eq("state", "transcribing")
    .eq("provider_confirmed", false)
    .eq("id", sesion.id)
    .select(CAMPOS)
    .maybeSingle();

  if (error || !data) throw new ApiError(503, "No se pudo confirmar la solicitud al proveedor.");
  return data as unknown as CaptureSession;
}

/**
 * Registra que la aplicación de captura sigue viva.
 *
 * No cambia el estado y no puede cambiarlo: un latido es «sigo aquí», no «he
 * avanzado». Si un cliente pudiera mover la sesión con un latido, el latido
 * dejaría de ser una señal y pasaría a ser otra forma de escribir.
 *
 * Se niega en los estados terminales: latir sobre una captura terminada no
 * significa nada y, si lo aceptara, la mantendría apareciendo como activa.
 */
export async function registrarLatido(sesion: CaptureSession): Promise<CaptureSession> {
  if (sesion.state === "completed" || sesion.state === "failed") {
    throw new ApiError(409, "La captura ya terminó: un latido no la reabre.");
  }

  const { data, error } = await db()
    .from("capture_sessions")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", sesion.id)
    // El estado tiene que seguir siendo el mismo que se leyó. Si cambió
    // mientras llegaba el latido, este llega tarde y no se aplica.
    .eq("state", sesion.state)
    .select(CAMPOS)
    .maybeSingle();

  if (error || !data) throw new ApiError(409, "El latido llegó tarde: la captura cambió de estado.");
  return data as unknown as CaptureSession;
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
  grabacionesPorRevisar: string[];
}> {
  const sesiones = await sesionesInterrumpidas(institutionId, minutos, minutosGrabando);
  const cerradas: string[] = [];
  const conCoste: string[] = [];

  const grabacionesPorRevisar: string[] = [];
  for (const sesion of sesiones) {
    if (sesion.state === "recording") {
      grabacionesPorRevisar.push(sesion.id);
      continue;
    }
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
    } catch (fallo) {
      // Se registra el **motivo**, no solo que falló. Un `catch` mudo aquí es
      // lo que hizo que un barrido que no cerraba nada pareciera un barrido que
      // no encontraba nada: dos problemas distintos con el mismo síntoma.
      //
      // El identificador se omite -ya va en el resultado- y del error se toma
      // solo su mensaje, que en esta capa es nuestro y no del proveedor.
      console.error(
        "[acta-pro] no se pudo cerrar una captura interrumpida:",
        fallo instanceof Error ? fallo.message : typeof fallo,
      );
    }
  }

  return { revisadas: sesiones.length, cerradas, conCoste, grabacionesPorRevisar };
}
