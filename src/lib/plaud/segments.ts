import { z } from "zod";

import { ApiError } from "@/lib/api/error";
import { speakerLabel, type NormalizedSegment } from "@/lib/deepgram/segments";

/**
 * Traduce la respuesta de PLAUD al contrato interno `NormalizedSegment`, que es
 * lo que acaba en la tabla `transcript_segments`.
 *
 * ## Una advertencia que hay que leer antes de confiar en este archivo
 *
 * **PLAUD no documenta la forma de su respuesta.** La documentación confirma
 * que la transcripción viene «speaker-diarized ... in JSON» y que hay un campo
 * `status`, pero no publica ningún ejemplo: ni los nombres de los campos, ni si
 * las marcas de tiempo vienen en segundos o milisegundos, ni cómo se identifica
 * a cada hablante.
 *
 * Así que aquí hay una **suposición declarada**, no un hecho. El esquema de
 * abajo describe la forma que se espera; si la real es distinta, este módulo
 * **falla ruidosamente y dice qué recibió**, en lugar de producir segmentos
 * silenciosamente mal alineados. Un acta con los tiempos corridos o los
 * hablantes cruzados es peor que un error.
 *
 * Cuando llegue la primera respuesta real, el ajuste es de este archivo y de
 * nada más: el resto de ACTA PRO habla `NormalizedSegment`.
 */

/** Nombres de campo esperados. Suposición, pendiente de confirmar. */
const SegmentoPlaud = z.object({
  start: z.number(),
  end: z.number(),
  text: z.string(),
  speaker: z.union([z.number(), z.string()]).optional(),
  confidence: z.number().optional(),
});

const RespuestaPlaud = z.object({
  status: z.string().optional(),
  segments: z.array(SegmentoPlaud),
});

export type SegmentoPlaud = z.infer<typeof SegmentoPlaud>;

/**
 * Si las marcas vienen en milisegundos, los números son grandes: una reunión de
 * una hora da 3 600 000 ms frente a 3 600 s. El umbral distingue los dos casos
 * sin tener que adivinar la unidad por adelantado.
 */
const UMBRAL_MILISEGUNDOS = 10_000;

function aSegundos(valor: number, parecenMilisegundos: boolean): number {
  return parecenMilisegundos ? valor / 1000 : valor;
}

/** Normaliza la etiqueta de hablante conservando la que venga, si viene. */
function etiquetaHablante(bruto: number | string | undefined, indice: number): string {
  if (typeof bruto === "number") return speakerLabel(bruto);
  if (typeof bruto === "string" && bruto.trim() !== "") return bruto.trim();
  // Sin hablante identificado no se inventa uno: se dice que no consta, y la
  // pantalla de asignación de hablantes obliga igualmente a resolverlo.
  return `Hablante sin identificar ${indice + 1}`;
}

export interface TranscripcionPlaud {
  text: string;
  duration: number;
  segments: NormalizedSegment[];
}

export function mapearTranscripcionPlaud(respuesta: unknown): TranscripcionPlaud {
  const analizada = RespuestaPlaud.safeParse(respuesta);

  if (!analizada.success) {
    // Se nombran las claves recibidas, nunca su contenido: puede llevar lo que
    // se dijo en la reunión.
    const claves =
      respuesta && typeof respuesta === "object"
        ? Object.keys(respuesta as Record<string, unknown>).slice(0, 12).join(", ")
        : typeof respuesta;
    throw new ApiError(
      502,
      `La respuesta de PLAUD no tiene la forma esperada. Claves recibidas: ${claves}. ` +
        "La forma real no está documentada y hay que confirmarla contra una respuesta " +
        "auténtica antes de dar por buena esta traducción.",
    );
  }

  const crudos = analizada.data.segments;
  if (crudos.length === 0) {
    throw new ApiError(502, "PLAUD devolvió una transcripción sin intervenciones.");
  }

  const mayor = Math.max(...crudos.map((s) => s.end));
  const parecenMilisegundos = mayor > UMBRAL_MILISEGUNDOS;

  const segments: NormalizedSegment[] = crudos.map((crudo, indice) => {
    const inicio = aSegundos(crudo.start, parecenMilisegundos);
    const fin = aSegundos(crudo.end, parecenMilisegundos);
    return {
      id: `plaud-${indice}`,
      speaker: etiquetaHablante(crudo.speaker, indice),
      start: inicio,
      // Un segmento que termina antes de empezar rompería el orden de la
      // transcripción; se acota en lugar de propagarlo.
      end: Math.max(fin, inicio),
      text: crudo.text.trim(),
      confidence: crudo.confidence ?? null,
      isFinal: true,
    };
  });

  return {
    text: segments.map((s) => s.text).join(" ").trim(),
    duration: Math.max(...segments.map((s) => s.end)),
    segments,
  };
}
