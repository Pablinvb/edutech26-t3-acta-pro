import { getEnv, isDeepgramConfigured } from "@/lib/env";
import { plaudEstaConfigurado } from "@/lib/plaud/client";

/**
 * Qué fuentes de transcripción existen y qué sabe hacer cada una.
 *
 * Esto no es una abstracción por gusto: Deepgram y PLAUD **no son
 * intercambiables**, y tratarlos como si lo fueran acabaría prometiendo en la
 * interfaz algo que el dispositivo no hace.
 *
 * - Deepgram transcribe **durante** la reunión, desde el navegador, con un
 *   token temporal. Es lo que hay hoy y sigue siendo la opción por defecto.
 * - PLAUD es un dispositivo con SDK **solo para iOS y Android**. No hay SDK de
 *   navegador ni de Node, de modo que Next.js no puede hablar con él: hace
 *   falta una aplicación nativa intermediaria. Y su transcripción es **por
 *   lotes**: se sube el audio y se consulta el resultado. La documentación
 *   leída no describe transcripción en vivo.
 *
 * Mientras no haya credenciales de socio, `plaud` aparece como no configurada
 * y nada cambia.
 */

export type FuenteTranscripcion = "deepgram" | "plaud";

export interface CapacidadesFuente {
  nombre: FuenteTranscripcion;
  configurada: boolean;
  /** ¿Entrega texto mientras la reunión ocurre? */
  enVivo: boolean;
  /** ¿Transcribe una grabación ya terminada? */
  pregrabado: boolean;
  /** ¿Necesita una aplicación nativa que ACTA PRO no es? */
  requiereAppNativa: boolean;
  nota: string;
}

export function capacidades(): CapacidadesFuente[] {
  const env = getEnv();

  return [
    {
      nombre: "deepgram",
      configurada: isDeepgramConfigured(env),
      enVivo: true,
      pregrabado: true,
      requiereAppNativa: false,
      nota: "Desde el navegador con token temporal. Fuente por defecto.",
    },
    {
      nombre: "plaud",
      configurada: plaudEstaConfigurado(),
      // Deliberadamente `false`. La documentación de PLAUD describe la
      // transcripción como un proceso por lotes con consulta periódica, y no
      // documenta entrega en vivo. Ponerlo en `true` sería inventarlo.
      enVivo: false,
      pregrabado: true,
      requiereAppNativa: true,
      nota: "Requiere aplicación nativa iOS/Android y credenciales de socio.",
    },
  ];
}

/**
 * La fuente que se usa si nadie elige.
 *
 * Siempre Deepgram mientras esté configurada: es la única que cubre el
 * recorrido completo sin piezas que ACTA PRO no controla.
 */
export function fuentePorDefecto(): FuenteTranscripcion | null {
  const disponibles = capacidades().filter((f) => f.configurada);
  if (disponibles.some((f) => f.nombre === "deepgram")) return "deepgram";
  return disponibles[0]?.nombre ?? null;
}

/** Fuentes que pueden transcribir en vivo. Hoy, solo una. */
export function fuentesEnVivo(): FuenteTranscripcion[] {
  return capacidades()
    .filter((f) => f.configurada && f.enVivo)
    .map((f) => f.nombre);
}
