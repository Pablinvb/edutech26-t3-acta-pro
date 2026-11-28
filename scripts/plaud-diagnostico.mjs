#!/usr/bin/env node
// Consulta un único trabajo ficticio existente. Las credenciales vienen del entorno.
import { z } from "zod";

const base = "https://platform-us.plaud.ai/developer/api";
const { PLAUD_CLIENT_ID, PLAUD_CLIENT_API_KEY, PLAUD_TRANSCRIPTION_ID, PLAUD_API_BASE_URL } = process.env;
const segmento = z.object({
  start: z.number(), end: z.number(), text: z.string(),
  speaker_id: z.string().optional(),
  speaker: z.union([z.number(), z.string()]).optional(), confidence: z.number().optional(),
});
async function diagnosticar() {
  if (process.argv.length > 2 || (PLAUD_API_BASE_URL && PLAUD_API_BASE_URL.replace(/\/$/, "") !== base)) {
    throw new Error("Configuración no admitida. Use la base oficial de Estados Unidos y ningún argumento.");
  }
  if (!PLAUD_CLIENT_ID || !PLAUD_CLIENT_API_KEY || !/^[\w-]{1,128}$/.test(PLAUD_TRANSCRIPTION_ID ?? "")) {
    throw new Error("Pendiente de credenciales y del identificador de una transcripción ficticia existente. Sin petición.");
  }
  const respuesta = await fetch(`${base}/open/partner/ai/transcriptions/${PLAUD_TRANSCRIPTION_ID}`, {
    redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "X-Client-Id": PLAUD_CLIENT_ID, "X-Client-Api-Key": PLAUD_CLIENT_API_KEY },
  }).catch(() => { throw new Error("No se pudo contactar directamente con PLAUD."); });
  if (!respuesta.ok) {
    const motivos = { 401: "credenciales rechazadas", 403: "permiso denegado", 404: "recurso inaccesible", 429: "límite de consultas" };
    throw new Error(`HTTP ${respuesta.status}: ${motivos[respuesta.status] ?? "consulta fallida"}.`);
  }
  const datos = await respuesta.json().catch(() => null);
  if (datos?.status === "SUCCESS" && z.array(segmento).nonempty().safeParse(datos.data?.results ?? datos.data?.segments ?? datos.segments).success) {
    console.log("Lectura autorizada y segmentos compatibles con el adaptador.");
  } else if (/^(pending|received|started|progress|processing|queued|running|in_progress)$/i.test(datos?.status ?? "")) {
    throw new Error("Lectura autorizada. Trabajo pendiente; contrato de segmentos aún sin validar.");
  } else {
    throw new Error("Lectura autorizada. Estado o segmentos incompatibles con el adaptador.");
  }
}
diagnosticar().catch((error) => { console.error(error.message); process.exitCode = 1; });
