import { ApiError } from "@/lib/api/error";
import {
  generateMinutesWithAnthropic,
  type GeneratedMinutes,
} from "@/lib/anthropic/generate-minutes";
import { generateMinutesSimulated, MODELO_SIMULADO } from "@/lib/anthropic/simulated";
import { getEnv, isAnthropicConfigured } from "@/lib/env";
import { exigirEntornoSinDatosReales } from "@/lib/testing/guards";
import type { MeetingDetail, TranscriptSegment } from "@/lib/types";

/**
 * Quién redacta el borrador del acta.
 *
 * Un solo sitio decide, y todo lo que genera actas pasa por aquí: la ruta
 * sincrónica, la función en segundo plano y el ejecutor local de trabajos. Si
 * cada uno eligiera por su cuenta, bastaría olvidarse en uno para que una
 * prueba gastara créditos o para que un atajo acabara donde no debe.
 *
 * `anthropic` es el valor por omisión, y eso también es deliberado: para que el
 * proveedor simulado se use hace falta pedirlo explícitamente **y** estar en un
 * entorno sin datos reales. Si el defecto fuera el simulado, un despliegue mal
 * configurado produciría actas inventadas sin que nadie lo notara.
 */

export const PROVEEDORES_DE_ACTAS = ["anthropic", "simulado"] as const;
export type ProveedorDeActas = (typeof PROVEEDORES_DE_ACTAS)[number];

/**
 * El proveedor configurado, antes de comprobar si se puede usar.
 *
 * Un valor desconocido **no** cae en el simulado por descuido: cae en
 * `anthropic`, que es el que no puede inventar nada.
 */
export function proveedorConfigurado(): ProveedorDeActas {
  return getEnv().ACTA_MINUTES_PROVIDER === "simulado" ? "simulado" : "anthropic";
}

/**
 * El proveedor que se va a usar de verdad, o un error explicando por qué no.
 *
 * Pedir el simulado en un entorno con datos reales **no** se degrada en
 * silencio al proveedor real: lanza. Degradarlo sería lo cómodo y lo peligroso:
 * una prueba que cree estar simulando y esté gastando créditos contra una base
 * de verdad.
 */
export function proveedorActivo(): ProveedorDeActas {
  const configurado = proveedorConfigurado();
  if (configurado === "simulado") {
    exigirEntornoSinDatosReales("proveedor de actas simulado");
    return "simulado";
  }
  if (!isAnthropicConfigured()) {
    throw new ApiError(503, "Anthropic no está configurado.");
  }
  return "anthropic";
}

/**
 * Lo que se guarda en la columna `generator` del acta.
 *
 * El simulado se registra como `demo`, que es el valor que esa columna ya
 * admite para «no lo escribió un modelo». El detalle va en `model`, que queda
 * en `simulado-v1`: la fila dice, sin ambigüedad y para siempre, que ese
 * borrador no salió de ningún modelo de lenguaje.
 */
export function generadorRegistrado(proveedor: ProveedorDeActas): "anthropic" | "demo" {
  return proveedor === "simulado" ? "demo" : "anthropic";
}

/**
 * Genera el borrador con el proveedor activo.
 *
 * Misma firma que `generateMinutesWithAnthropic`, a propósito: quien llama no
 * tiene que saber cuál está detrás, y cambiar de uno a otro no puede exigir
 * tocar el código que lo usa.
 */
export async function generarBorrador(
  detail: MeetingDetail,
  segments: TranscriptSegment[],
  hablantes: Record<string, string> = {},
  timeoutMs?: number,
): Promise<GeneratedMinutes & { proveedor: ProveedorDeActas }> {
  const proveedor = proveedorActivo();
  const resultado =
    proveedor === "simulado"
      ? await generateMinutesSimulated(detail, segments, hablantes, timeoutMs)
      : await generateMinutesWithAnthropic(detail, segments, hablantes, timeoutMs);

  // Comprobación de seguridad, no de tipos: si el simulado devolviera un modelo
  // que no es el suyo, un acta simulada podría pasar por generada. Es barato
  // cerrarlo aquí.
  if (proveedor === "simulado" && resultado.model !== MODELO_SIMULADO) {
    throw new ApiError(500, "El proveedor simulado no se identificó como tal.");
  }

  return { ...resultado, proveedor };
}
