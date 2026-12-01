import type { MinutesGenerator } from "@/lib/types";

/**
 * Cómo se nombra la procedencia de un acta donde la lee una persona.
 *
 * ## Por qué esto importa más de lo que parece
 *
 * El PDF de un acta es el documento que circula por la institución y el que
 * alguien puede tener que defender. Si dice «borrador asistido por IA» cuando
 * lo redactó una persona, o calla que salió del resumen de un dispositivo en
 * lugar de la transcripción, está afirmando algo que no es cierto sobre quién
 * responde de su contenido.
 *
 * De ahí que cada origen tenga su frase, y que ninguna insinúe una precisión
 * que no hubo. En particular, un acta elaborada desde el resumen de PLAUD
 * **no** se presenta como salida de una diarización fiable: en la reunión que
 * motivó esta función, Deepgram atribuyó 134 minutos a una sola voz entre nueve
 * personas presentes.
 */
export const ETIQUETA_ORIGEN: Record<MinutesGenerator, string> = {
  anthropic: "borrador asistido por IA desde la transcripción, revisado por la persona responsable",
  demo: "borrador de demostración",
  resumen_plaud:
    "elaborada a partir del resumen del dispositivo PLAUD y revisada por la persona responsable",
  redaccion_humana: "redactada por la persona responsable de la institución",
};

/** La frase para el pie del PDF y las pantallas de revisión. */
export function etiquetaDeOrigen(generator: MinutesGenerator): string {
  return ETIQUETA_ORIGEN[generator] ?? "origen no registrado";
}

/**
 * Si el origen exige declarar en el documento que **no** proviene de una
 * atribución de voz fiable.
 *
 * Es lo que evita que un acta hecha desde un resumen se lea como si cada
 * intervención estuviera atribuida por la transcripción.
 */
export function requiereAvisoDeAtribucion(generator: MinutesGenerator): boolean {
  return generator === "resumen_plaud" || generator === "redaccion_humana";
}

/** Los tres orígenes que una persona puede elegir al crear un acta. */
export const ORIGENES_ELEGIBLES = [
  {
    valor: "resumen_plaud" as const,
    titulo: "Desde el resumen de PLAUD",
    descripcion:
      "Para cuando la transcripción no sirve para atribuir. El resumen se conserva como evidencia junto al audio.",
  },
  {
    valor: "redaccion_humana" as const,
    titulo: "Redacción propia",
    descripcion: "Usted escribe el acta. Queda registrado que la redactó una persona, no una IA.",
  },
];
