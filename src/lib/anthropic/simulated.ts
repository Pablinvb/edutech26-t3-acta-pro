import { ApiError } from "@/lib/api/error";
import type { GeneratedMinutes } from "@/lib/anthropic/generate-minutes";
import { generateDemoMinutes, isDemoTranscript } from "@/lib/demo/demo-minutes";
import {
  findOrphanSourceIds,
  MinutesSchema,
  normalizeMinutes,
  type Minutes,
} from "@/lib/schemas/minutes";
import type { MeetingDetail, TranscriptSegment } from "@/lib/types";

/**
 * Proveedor simulado de borradores de acta.
 *
 * ## Qué hace y qué no
 *
 * **No analiza nada.** No interpreta la conversación, no infiere intenciones y
 * no resume. Lo que hace es derivar una estructura válida **mecánicamente** a
 * partir de los segmentos: cita texto literal, agrupa por posición y detecta
 * acuerdos por palabras clave. Eso es todo, y está dicho así en las propias
 * advertencias del acta que produce.
 *
 * La distinción importa porque un borrador simulado que *pareciera* analizado
 * sería peor que ninguno: alguien lo leería como el trabajo de un modelo.
 *
 * ## Por qué respeta el contrato de Anthropic
 *
 * Misma firma, mismo tipo de retorno y, sobre todo, **la misma validación**:
 * pasa por `normalizeMinutes`, por `MinutesSchema` y por la comprobación de
 * segmentos huérfanos, exactamente igual que la salida del modelo. Si una de
 * esas tres dejara de cumplirse, esto fallaría como fallaría el modelo.
 *
 * Eso es lo que hace útil la prueba: el recorrido no ejercita un camino
 * paralelo más permisivo, sino el mismo endurecimiento.
 *
 * ## Dónde se puede usar
 *
 * Solo donde no haya datos reales. Lo vigila `src/lib/testing/guards.ts`, y
 * quien decide activarlo es `src/lib/anthropic/provider.ts`.
 */

export const MODELO_SIMULADO = "simulado-v1";

const AVISO_PRINCIPAL =
  "Borrador generado por el proveedor SIMULADO de ACTA PRO. No intervino ningún modelo de lenguaje: " +
  "no hay análisis, interpretación ni resumen del contenido. No use este borrador como acta.";

/** Palabras con las que una intervención *puede* estar enunciando un acuerdo. */
const SENALES_DE_ACUERDO = /\b(acord|acuerdo|me comprometo|compromiso|enviar[ée]|revisar[ée]|quedamos)/i;
const SENALES_DE_COMPROMISO = /\b(me comprometo|compromiso)/i;

function recortar(texto: string, maximo = 70): string {
  const limpio = texto.trim().replace(/\s+/g, " ");
  if (limpio.length <= maximo) return limpio;
  return `${limpio.slice(0, maximo - 1).trimEnd()}…`;
}

function nombreDeHablante(hablantes: Record<string, string>, etiqueta: string): string {
  return hablantes[etiqueta] ?? etiqueta;
}

/**
 * Construye un borrador estructuralmente válido para cualquier transcripción.
 *
 * El criterio de cada campo:
 *
 * - `topics` agrupa los segmentos de tres en tres **por posición**, no por
 *   tema. El título es el comienzo literal del primer segmento del grupo, para
 *   que nadie lo confunda con un titular redactado.
 * - `facts` cita cada intervención **textualmente** y la atribuye a quien la
 *   dijo. Una cita es honesta; una paráfrasis sería análisis.
 * - `agreements` y `commitments` salen de buscar palabras clave. Es un filtro
 *   de texto, y el acta lo dice.
 * - `language_flags` queda vacío: detectar lenguaje subjetivo **sí** requiere
 *   interpretación, así que no se finge.
 */
function borradorEstructural(
  detail: MeetingDetail,
  segments: TranscriptSegment[],
  hablantes: Record<string, string>,
): Minutes {
  const porId = (segmento: TranscriptSegment) => segmento.id;

  const grupos: TranscriptSegment[][] = [];
  for (let i = 0; i < segments.length; i += 3) grupos.push(segments.slice(i, i + 3));

  const conAcuerdo = segments.filter((s) => SENALES_DE_ACUERDO.test(s.text));
  const conCompromiso = conAcuerdo.filter((s) => SENALES_DE_COMPROMISO.test(s.text));
  // Un segmento no cuenta dos veces: si es compromiso, no se repite como acuerdo.
  const soloAcuerdo = conAcuerdo.filter((s) => !SENALES_DE_COMPROMISO.test(s.text));

  const participantes = [...new Set(segments.map((s) => nombreDeHablante(hablantes, s.speaker_label)))];

  return {
    summary:
      `Transcripción de ${segments.length} intervenciones de ${participantes.length} ` +
      `${participantes.length === 1 ? "hablante" : "hablantes"} sobre «${detail.meeting.title}». ` +
      "Este texto describe la transcripción; no la interpreta.",
    meeting_reason: detail.meeting.title,
    topics: grupos.map((grupo, indice) => ({
      title: `Bloque ${indice + 1}: ${recortar(grupo[0].text, 50)}`,
      description:
        `Agrupación por posición de ${grupo.length} ` +
        `${grupo.length === 1 ? "intervención" : "intervenciones"} consecutivas. ` +
        "No corresponde a un tema identificado por análisis.",
      source_segment_ids: grupo.map(porId),
    })),
    facts: segments.map((segmento) => ({
      statement: `Cita literal: «${segmento.text.trim()}»`,
      attributed_to: nombreDeHablante(hablantes, segmento.speaker_label),
      source_segment_ids: [porId(segmento)],
    })),
    agreements: soloAcuerdo.map((segmento) => ({
      description: `Posible acuerdo detectado por palabras clave: «${recortar(segmento.text, 120)}»`,
      responsible: nombreDeHablante(hablantes, segmento.speaker_label),
      due_date: null,
      source_segment_ids: [porId(segmento)],
    })),
    commitments: conCompromiso.map((segmento) => ({
      description: `Posible compromiso detectado por palabras clave: «${recortar(segmento.text, 120)}»`,
      responsible: nombreDeHablante(hablantes, segmento.speaker_label),
      due_date: null,
      source_segment_ids: [porId(segmento)],
    })),
    follow_up: segments.length
      ? [
          {
            action:
              "Revisar la transcripción completa y redactar el acta a mano, o generarla con el proveedor real.",
            date: null,
            source_segment_ids: [porId(segments[segments.length - 1])],
          },
        ]
      : [],
    pending_items: [
      "Todo el contenido del acta: el proveedor simulado no redacta, solo estructura.",
    ],
    contradictions: [],
    // Detectar lenguaje subjetivo exige interpretar. No se finge.
    language_flags: [],
    review_warnings: [
      AVISO_PRINCIPAL,
      "Los temas son agrupaciones por posición, no por contenido.",
      "Los acuerdos y compromisos provienen de una búsqueda de palabras clave y pueden ser falsos positivos u omisiones.",
    ],
  };
}

/**
 * Genera un borrador sin llamar a ningún proveedor externo.
 *
 * Acepta el mismo plazo que el proveedor real y lo ignora, porque no hay nada
 * que esperar. Se mantiene en la firma para que el contrato sea el mismo y el
 * código que llama no tenga que saber cuál está activo.
 */
export async function generateMinutesSimulated(
  detail: MeetingDetail,
  segments: TranscriptSegment[],
  hablantes: Record<string, string> = {},
  timeoutMs?: number,
): Promise<GeneratedMinutes> {
  // El plazo se recibe para que la firma coincida con la del proveedor real y
  // se ignora porque aqui no hay nada que esperar. Se consume de forma explicita
  // en lugar de dejarlo sin usar: asi queda claro que la omision es deliberada.
  void timeoutMs;
  if (segments.length === 0) {
    throw new ApiError(409, "No hay transcripción para generar el acta.");
  }

  // Con la transcripción de demostración se usa el acta curada, que es la que
  // enseña la aplicación en su mejor forma. Sigue siendo ficción y sigue
  // rotulada: se le añade el aviso principal delante de los suyos.
  const base = isDemoTranscript(segments)
    ? (() => {
        const curada = generateDemoMinutes(segments, hablantes);
        return { ...curada, review_warnings: [AVISO_PRINCIPAL, ...curada.review_warnings] };
      })()
    : borradorEstructural(detail, segments, hablantes);

  // El mismo endurecimiento que se aplica a la salida del modelo. Si el
  // simulado pasara por un camino más permisivo, la prueba no verificaría el
  // que de verdad corre en producción.
  const { minutes, warnings } = normalizeMinutes(base);
  const validadas = MinutesSchema.safeParse(minutes);
  if (!validadas.success) {
    throw new ApiError(500, "El proveedor simulado produjo un borrador que no cumple el esquema.");
  }

  const huerfanos = findOrphanSourceIds(validadas.data, new Set(segments.map((s) => s.id)));
  if (huerfanos.length > 0) {
    throw new ApiError(
      500,
      `El proveedor simulado citó segmentos inexistentes: ${huerfanos.slice(0, 5).join(", ")}.`,
    );
  }

  return {
    minutes: {
      ...validadas.data,
      review_warnings: [...validadas.data.review_warnings, ...warnings],
    },
    model: MODELO_SIMULADO,
    usage: { input_tokens: 0, output_tokens: 0 },
  };
}
