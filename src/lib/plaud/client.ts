import { ApiError } from "@/lib/api/error";
import { getEnv } from "@/lib/env";

/**
 * Cliente de la Transcription API de PLAUD.
 *
 * **Solo usa rutas que figuran en la documentación oficial.** Nada de lo que
 * hay aquí está inventado, y lo que no se pudo confirmar está marcado como tal
 * en lugar de rellenarse con una suposición. El informe completo de lo
 * documentado y lo que no, en `docs/INTEGRACION_PLAUD.md`.
 *
 * Rutas documentadas, sobre la base `https://platform-us.plaud.ai/developer/api`:
 *
 *   POST /open/partner/files/upload/generate-presigned-urls   (token de usuario)
 *   POST /open/partner/files/upload/complete-upload           (token de usuario)
 *   POST /open/partner/ai/transcriptions/                     (credenciales de socio)
 *   GET  /open/partner/ai/transcriptions/{id}                 (credenciales de socio)
 *
 * Las dos primeras las ejecuta la aplicación nativa, que es quien tiene el
 * token del usuario y el audio. Este cliente cubre las dos últimas, que son las
 * que corresponden al servidor de ACTA PRO.
 *
 * Comprobado el 2026-11-27 sin credenciales: el host resuelve y las rutas
 * responden **401**, no 404. Existen; falta la autorización.
 */

const RUTA_TRANSCRIPCIONES = "/open/partner/ai/transcriptions/";

/** Estado que documenta el README de PLAUD. Es el único campo confirmado. */
export const ESTADO_COMPLETADO = "SUCCESS";

export interface CredencialesPlaud {
  baseUrl: string;
  clientId: string;
  apiKey: string;
}

export function credencialesPlaud(): CredencialesPlaud | null {
  const env = getEnv();
  if (!env.PLAUD_CLIENT_ID || !env.PLAUD_CLIENT_API_KEY) return null;
  return {
    baseUrl: env.PLAUD_API_BASE_URL,
    clientId: env.PLAUD_CLIENT_ID,
    apiKey: env.PLAUD_CLIENT_API_KEY,
  };
}

export function plaudEstaConfigurado(): boolean {
  return credencialesPlaud() !== null;
}

/**
 * Une la base con la ruta **sin perder el camino de la base**.
 *
 * `new URL("/open/...", "https://host/developer/api")` devuelve
 * `https://host/open/...`: una ruta que empieza por barra es absoluta y
 * descarta el `/developer/api` de la base. Eso es lo que hacía este cliente, y
 * el resultado era un 404 en todas las llamadas.
 *
 * El fallo no se notaba porque sin credenciales no se llamaba a nada, y el día
 * que llegaran, cada petición habría devuelto 404 y lo primero que se habría
 * revisado serían las credenciales —que estarían bien—. Lo encontró
 * `scripts/plaud-diagnostico.mjs`: la misma ruta da 404 construida así y 401
 * construida bien, y 401 es la respuesta correcta para una ruta que existe.
 */
export function urlDePlaud(baseUrl: string, ruta: string): URL {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return new URL(ruta.replace(/^\/+/, ""), base);
}

async function peticion(
  credenciales: CredencialesPlaud,
  ruta: string,
  init: RequestInit = {},
): Promise<unknown> {
  const respuesta = await fetch(urlDePlaud(credenciales.baseUrl, ruta), {
    ...init,
    redirect: "error",
    headers: {
      // Nombres de cabecera tal como los documenta PLAUD.
      "X-Client-Id": credenciales.clientId,
      "X-Client-Api-Key": credenciales.apiKey,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });

  if (respuesta.status === 401 || respuesta.status === 403) {
    // No se registra el cuerpo: podría llevar datos de la reunión.
    throw new ApiError(502, "PLAUD rechazó las credenciales. Revise la configuración.");
  }
  if (!respuesta.ok) {
    throw new ApiError(502, `PLAUD respondió ${respuesta.status} al consultar la transcripción.`);
  }

  return respuesta.json();
}

/**
 * Pide a PLAUD que transcriba un audio ya subido por la aplicación nativa.
 *
 * El cuerpo exacto que espera este endpoint **no aparece en la documentación
 * leída**: se sabe la ruta, el método y las cabeceras, no el esquema. Por eso
 * se pasa tal cual lo que entregue quien llama, en lugar de inventar nombres de
 * campo que luego habría que deshacer.
 */
export async function solicitarTranscripcion(cuerpo: Record<string, unknown>): Promise<unknown> {
  const credenciales = credencialesPlaud();
  if (!credenciales) throw new ApiError(503, "PLAUD no está configurado.");

  return peticion(credenciales, RUTA_TRANSCRIPCIONES, {
    method: "POST",
    body: JSON.stringify(cuerpo),
  });
}

/** Consulta una transcripción por su identificador. */
export async function consultarTranscripcion(id: string): Promise<unknown> {
  const credenciales = credencialesPlaud();
  if (!credenciales) throw new ApiError(503, "PLAUD no está configurado.");
  if (!/^[\w-]{1,128}$/.test(id)) {
    throw new ApiError(400, "Identificador de transcripción inválido.");
  }

  return peticion(credenciales, `${RUTA_TRANSCRIPCIONES}${id}`, { method: "GET" });
}

/**
 * Espera a que la transcripción termine.
 *
 * PLAUD **no documenta webhooks**: el mecanismo descrito es consultar cada
 * cinco segundos hasta veinte minutos. Eso es exactamente lo que se hace aquí,
 * y por eso esto no puede vivir en una ruta de Next: veinte minutos no caben
 * en una función. Su sitio es la función en segundo plano, como la generación
 * del acta.
 */
export async function esperarTranscripcion(
  id: string,
  opciones: { intervaloMs?: number; limiteMs?: number } = {},
): Promise<unknown> {
  const intervalo = opciones.intervaloMs ?? 5_000;
  const limite = opciones.limiteMs ?? 20 * 60_000;
  const hasta = Date.now() + limite;

  for (;;) {
    const respuesta = await consultarTranscripcion(id);
    const estado =
      respuesta && typeof respuesta === "object" && "status" in respuesta
        ? String((respuesta as { status: unknown }).status)
        : null;

    if (estado === ESTADO_COMPLETADO) return respuesta;

    // Un estado desconocido no se interpreta como «sigue trabajando»: si PLAUD
    // devolviera un fallo con otro nombre, esperar veinte minutos a algo que ya
    // terminó mal sería lo peor de ambos mundos.
    if (estado && !/^(pending|received|started|progress|processing|queued|running|in_progress)$/i.test(estado)) {
      throw new ApiError(502, `PLAUD terminó la transcripción con estado «${estado}».`);
    }

    if (Date.now() + intervalo > hasta) {
      throw new ApiError(504, "PLAUD no devolvió la transcripción dentro del plazo.");
    }
    await new Promise((listo) => setTimeout(listo, intervalo));
  }
}
