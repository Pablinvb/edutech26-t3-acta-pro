import { ApiError } from "@/lib/api/error";
import { BUCKET_AUDIO, type CaptureSession } from "@/lib/capture/repository";
import { transcribePrerecorded } from "@/lib/deepgram/prerecorded";
import type { NormalizedSegment } from "@/lib/deepgram/segments";
import { DEMO_TRANSCRIPT, DEMO_TRANSCRIPT_DURATION_SECONDS } from "@/lib/demo/seed-data";
import { getEnv, isDeepgramConfigured } from "@/lib/env";
import { baseDeDatosLocal, entornoSinDatosReales, exigirEntornoSinDatosReales } from "@/lib/testing/guards";
import {
  consultarTranscripcion,
  ESTADO_COMPLETADO,
  plaudEstaConfigurado,
  solicitarTranscripcion,
} from "@/lib/plaud/client";
import { mapearTranscripcionPlaud } from "@/lib/plaud/segments";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * El tramo del flujo que va del audio a los segmentos normalizados.
 *
 *   sesión de captura → audio → proveedor → segmentos normalizados
 *
 * Lo que viene después —identificación de hablantes y generación del acta— ya
 * existe y no se toca: los segmentos acaban en `transcript_segments`, la
 * pantalla de hablantes los asigna y el generador de siempre produce el acta.
 * Este módulo **no** resume, no interpreta y no escribe nada del acta.
 *
 * Tres proveedores, y la diferencia entre ellos importa:
 *
 * - `deepgram` descarga el audio del bucket privado y lo transcribe. Es el
 *   camino que funciona hoy de verdad.
 * - `plaud` pide la transcripción a PLAUD y espera su resultado. Funciona en
 *   cuanto haya credenciales; sin ellas no se intenta y se dice por qué.
 * - `simulado` no transcribe nada: devuelve la transcripción ficticia. Existe
 *   para poder recorrer el flujo completo sin dispositivo ni credenciales, y
 *   **va rotulado como simulado en todas partes**: en la respuesta, en el
 *   evento, en la auditoría y en la columna `provider` de la sesión. Si alguien
 *   mira esa fila dentro de seis meses, tiene que saber que ese texto no salió
 *   de ninguna reunión.
 */

export const PROVEEDORES = ["deepgram", "plaud", "simulado"] as const;
export type Proveedor = (typeof PROVEEDORES)[number];

export interface ResultadoTranscripcion {
  segments: NormalizedSegment[];
  duration: number;
  /** `true` cuando el texto no proviene de ningún audio real. */
  simulado: boolean;
  /** Identificador del proveedor, cuando lo da. Sirve para reintentar. */
  referenciaProveedor: string | null;
}

function transcripcionSimulada(): ResultadoTranscripcion {
  return {
    segments: DEMO_TRANSCRIPT.map((segmento, indice) => ({
      id: `simulado-${indice + 1}`,
      speaker: segmento.speaker_label,
      start: segmento.start_seconds,
      end: segmento.end_seconds,
      text: segmento.text,
      confidence: segmento.confidence,
      isFinal: true as const,
    })),
    duration: DEMO_TRANSCRIPT_DURATION_SECONDS,
    simulado: true,
    referenciaProveedor: null,
  };
}

/**
 * URL firmada y de vida corta para que el proveedor lea el audio.
 *
 * Cinco minutos: suficiente para que Deepgram lo descargue y poco para que una
 * URL filtrada sirva de algo. El bucket es privado y no se abre.
 */
async function urlFirmadaDelAudio(path: string): Promise<string> {
  const { data, error } = await createSupabaseAdminClient()
    .storage.from(BUCKET_AUDIO)
    .createSignedUrl(path, 300);
  if (error || !data) throw new ApiError(404, "El audio de la captura no está disponible.");
  return data.signedUrl;
}

/**
 * Transcribe ahora mismo, dentro de la petición.
 *
 * Solo para los proveedores que caben en una función sincrónica: el simulado no
 * llama a nadie, y Deepgram sobre una grabación escolar responde en segundos.
 * PLAUD **no** entra aquí, y tiene su propio camino más abajo.
 *
 * No escribe en la base: devuelve el resultado y deja que quien llame decida
 * qué hacer con él. Así una excepción a mitad no deja la sesión diciendo que
 * terminó bien.
 */
export async function transcribirAhora(
  sesion: CaptureSession,
  proveedor: "deepgram" | "simulado",
): Promise<ResultadoTranscripcion> {
  if (proveedor === "simulado") {
    // La misma guarda que el proveedor simulado de actas, y no `DEMO_MODE` a
    // secas: lo que autoriza un atajo es que el entorno no tenga datos reales
    // -base local o modo demostracion-, no una bandera que se puede colar en un
    // despliegue. Tener dos criterios distintos para la misma clase de atajo es
    // como se acaba abriendo uno de los dos sin querer.
    exigirEntornoSinDatosReales("proveedor de transcripción simulado");
    return transcripcionSimulada();
  }

  if (!isDeepgramConfigured()) {
    throw new ApiError(503, "Deepgram no está configurado.");
  }
  if (!sesion.audio_path) {
    throw new ApiError(409, "La captura no tiene audio transferido que transcribir.");
  }

  // Deepgram no puede descargar una URL firmada que apunta al localhost del docente.
  const resultado = await transcribirAudioGuardado(sesion.audio_path);
  return {
    segments: resultado.segments,
    duration: resultado.duration,
    simulado: false,
    referenciaProveedor: null,
  };
}

export async function transcribirAudioGuardado(path: string) {
  if (!baseDeDatosLocal()) {
    return transcribePrerecorded({ url: await urlFirmadaDelAudio(path) }, "application/json");
  }
  const { data, error } = await createSupabaseAdminClient().storage.from(BUCKET_AUDIO).download(path);
  if (error || !data?.size) throw new ApiError(503, "No se pudo recuperar el audio local.");
  return transcribePrerecorded(await data.arrayBuffer(), data.type || "application/octet-stream");
}

/**
 * Encarga la transcripción a PLAUD y devuelve su identificador.
 *
 * Se separa de la recogida porque PLAUD **no tiene webhooks**: el mecanismo
 * documentado es consultar cada cinco segundos hasta veinte minutos, y veinte
 * minutos no caben en una función sincrónica de este plan, que se corta a los
 * treinta segundos. Esperar aquí garantizaría un tiempo de espera agotado
 * justo en las reuniones largas, que son las que más importan.
 *
 * Así que esta función pide y sale. La espera se convierte en consultas
 * sucesivas a `recogerDePlaud`, una por cada vez que la pantalla pregunta.
 */
export async function prepararAudioPlaud(sesion: CaptureSession): Promise<string> {
  if (!plaudEstaConfigurado()) {
    throw new ApiError(
      503,
      "PLAUD no está configurado. Faltan las credenciales de socio y, antes que eso, " +
        "confirmar que el dispositivo es compatible.",
    );
  }
  if (!sesion.audio_path) {
    throw new ApiError(409, "La captura no tiene audio transferido que transcribir.");
  }

  return urlFirmadaDelAudio(sesion.audio_path);
}

export async function pedirAPlaud(audioUrl: string): Promise<string> {
  const solicitud = await solicitarTranscripcion({
    file_url: audioUrl,
    params: { transcribe: { language: "auto", model: "plaud-fast-whisper" },
      diarization: { enabled: true, return_embedding: false } },
  });
  const dato = solicitud as { transcription_id?: unknown; data?: { task_id?: unknown }; id?: unknown } | null;
  const id = dato?.transcription_id ?? dato?.data?.task_id ?? dato?.id;
  if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id)) {
    throw new ApiError(
      502,
      "PLAUD aceptó la solicitud pero no devolvió un identificador reconocible. " +
        "La forma de esta respuesta no está documentada y hay que confirmarla contra " +
        "una respuesta auténtica.",
    );
  }
  return id;
}

/**
 * Pregunta a PLAUD **una vez** si la transcripción está lista.
 *
 * Devuelve `null` cuando sigue trabajando, de modo que quien llame pueda
 * contestar «todavía» sin tratarlo como un error. Si PLAUD informa de un estado
 * que no es ni éxito ni trabajo en curso, lanza: esperar veinte minutos a algo
 * que ya terminó mal es lo peor de ambos mundos.
 */
export async function recogerDePlaud(id: string): Promise<ResultadoTranscripcion | null> {
  const respuesta = await consultarTranscripcion(id);
  const estado =
    respuesta && typeof respuesta === "object" && "status" in respuesta
      ? String((respuesta as { status: unknown }).status)
      : null;

  if (estado !== ESTADO_COMPLETADO) {
    if (!estado || !/^(pending|received|started|progress|processing|queued|running|in_progress)$/i.test(estado)) {
      throw new ApiError(502, "PLAUD indicó un fallo o un estado desconocido. Revise el trabajo existente.");
    }
    return null;
  }

  const mapeada = mapearTranscripcionPlaud(respuesta);
  return {
    segments: mapeada.segments,
    duration: mapeada.duration,
    simulado: false,
    referenciaProveedor: id,
  };
}

/**
 * Qué proveedores se pueden pedir ahora mismo, y por qué no los demás.
 *
 * La interfaz lo usa para no ofrecer un botón que va a devolver 503.
 */
export function proveedoresDisponibles(): {
  proveedor: Proveedor;
  disponible: boolean;
  motivo: string | null;
}[] {
  const env = getEnv();
  return [
    {
      proveedor: "deepgram",
      disponible: isDeepgramConfigured(env),
      motivo: isDeepgramConfigured(env) ? null : "Falta configurar Deepgram.",
    },
    {
      proveedor: "plaud",
      disponible: plaudEstaConfigurado(),
      motivo: plaudEstaConfigurado()
        ? null
        : "Faltan las credenciales de socio de PLAUD y confirmar la compatibilidad del dispositivo.",
    },
    {
      proveedor: "simulado",
      disponible: entornoSinDatosReales(),
      motivo: entornoSinDatosReales()
        ? null
        : "El proveedor simulado solo existe con base de datos local o en modo demostración.",
    },
  ];
}
