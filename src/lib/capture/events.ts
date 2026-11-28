import { z } from "zod";

import { CAPTURE_STATES } from "@/lib/capture/state";

/**
 * Contratos de los eventos internos de captura.
 *
 * Existen **ahora** para que la automatización posterior no tenga que
 * inventarse un formato ni leer la base de datos por su cuenta. Hoy nadie los
 * consume fuera de ACTA PRO: no hay n8n, no hay flujos y no hay nada escuchando
 * desde fuera.
 *
 * Dos reglas que conviene no romper cuando llegue ese momento:
 *
 * 1. **Un evento no lleva contenido de la reunión.** Ni transcripción, ni
 *    nombres de estudiantes, ni el audio. Lleva identificadores y estados. Si
 *    algún día estos eventos salen hacia un sistema externo, lo que salga no
 *    debe ser material que no pueda salir.
 * 2. **Un evento describe algo que ya pasó**, en pasado y sin ambigüedad. No es
 *    una orden ni una intención.
 */

export const CAPTURE_EVENTS = [
  "device.connected",
  "recording.started",
  "recording.stopped",
  "audio.transferred",
  "transcription.requested",
  "transcription.completed",
  "transcription.failed",
] as const;

export type CaptureEventName = (typeof CAPTURE_EVENTS)[number];

/**
 * Quién transcribió.
 *
 * `simulado` está aquí por una razón concreta: sin dispositivo y sin
 * credenciales, la única manera de recorrer el flujo completo es con una
 * transcripción ficticia, y ese recorrido deja eventos guardados. Si el evento
 * no pudiera decir «esto fue simulado», el historial de una prueba sería
 * indistinguible del de una reunión real. Preferimos que el registro lo diga.
 */
const PROVEEDOR = z.enum(["plaud", "deepgram", "simulado"]);

/** Lo que todo evento lleva, pase lo que pase. */
const BaseEvento = z.object({
  /** Identificador propio del evento, para que un consumidor pueda deduplicar. */
  id: z.string().uuid(),
  sesion_id: z.string().uuid(),
  meeting_id: z.string().uuid(),
  institution_id: z.string().uuid(),
  /** Momento en que ocurrió, no en que se entregó. */
  ocurrido_en: z.string().datetime(),
  estado: z.enum(CAPTURE_STATES),
});

export const EventoCaptura = z.discriminatedUnion("evento", [
  BaseEvento.extend({
    evento: z.literal("device.connected"),
    /** Modelo tal como lo reporta el SDK. Nunca el número de serie completo. */
    dispositivo_modelo: z.string().max(64),
  }),
  BaseEvento.extend({ evento: z.literal("recording.started") }),
  BaseEvento.extend({
    evento: z.literal("recording.stopped"),
    duracion_segundos: z.number().nonnegative(),
  }),
  BaseEvento.extend({
    evento: z.literal("audio.transferred"),
    bytes: z.number().int().nonnegative(),
    /** Huella del archivo, para cotejar que llegó entero. */
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  BaseEvento.extend({
    evento: z.literal("transcription.requested"),
    proveedor: PROVEEDOR,
  }),
  BaseEvento.extend({
    evento: z.literal("transcription.completed"),
    proveedor: PROVEEDOR,
    intervenciones: z.number().int().nonnegative(),
  }),
  BaseEvento.extend({
    evento: z.literal("transcription.failed"),
    proveedor: PROVEEDOR,
    /**
     * Motivo legible, no el error crudo: un mensaje de proveedor puede traer
     * fragmentos de lo que se dijo.
     */
    motivo: z.string().max(200),
  }),
]);

export type EventoCaptura = z.infer<typeof EventoCaptura>;

/**
 * Comprueba un evento antes de registrarlo.
 *
 * Se valida en la entrada y no al consumirlo: un evento mal formado que ya está
 * guardado es un problema de todos los que vengan después.
 */
export function validarEvento(entrada: unknown): EventoCaptura {
  return EventoCaptura.parse(entrada);
}

/** Qué estado deja cada evento. Mantiene el registro y la sesión de acuerdo. */
export const ESTADO_TRAS_EVENTO: Record<CaptureEventName, (typeof CAPTURE_STATES)[number]> = {
  "device.connected": "connected",
  "recording.started": "recording",
  "recording.stopped": "transferring",
  "audio.transferred": "transcribing",
  "transcription.requested": "transcribing",
  "transcription.completed": "completed",
  "transcription.failed": "failed",
};
