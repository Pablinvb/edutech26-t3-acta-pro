#!/usr/bin/env node
/**
 * Piloto real: PLAUD CLI oficial -> descarga autorizada -> ACTA PRO.
 * No usa el SDK Embedded ni simula una conexion BLE.
 * Requiere audio sincronizado, sesion docente Supabase y consentimiento.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { delimiter, join, resolve } from "node:path";
import { existsSync } from "node:fs";

const ejecutar = promisify(execFile);
const LIMITE_BYTES = 45 * 1024 * 1024;

async function obtenerEnlace(id) {
  // npm instala un .cmd en Windows, que execFile no puede ejecutar directamente.
  let programa = "plaud";
  const argumentos = ["audio", id];
  if (process.platform === "win32") {
    const bin = (process.env.PATH ?? "").split(delimiter)
      .filter(Boolean)
      .map(dir => join(dir, "node_modules", "@plaud-ai", "cli", "dist", "index.js"))
      .find(path => existsSync(path));
    obligatorio(bin, "Instale @plaud-ai/cli y agregue el directorio global de npm al PATH.");
    programa = process.execPath;
    argumentos.unshift(bin);
  }
  const salida = await ejecutar(programa, argumentos, { timeout: 30000, maxBuffer: 500000 })
    .catch(() => { throw new Error("El CLI de PLAUD no pudo recuperar el enlace. Compruebe la sesión."); });
  return enlaceDePlaud(salida.stdout);
}

export function enlaceDePlaud(salida) {
  // El comando oficial devuelve una URL temporal. Nunca se muestra el token.
  const candidatas = [...salida.matchAll(/https:\/\/[^\s"'<>]+/g)];
  for (const candidata of candidatas) {
    try {
      const url = new URL(candidata[0].replace(/[),.;]+$/, ""));
      if (url.protocol !== "https:" || !url.hostname.includes(".")) continue;
      if (/(^|\.)(localhost|local|internal)$/.test(url.hostname)) continue;
      return url.toString();
    } catch { /* ignorar texto ajeno a una URL */ }
  }
  throw new Error("PLAUD CLI no devolvio una URL HTTPS de audio. Compruebe 'plaud login' y 'plaud audio <ID>'.");
}

export function parametros(argv) {
  const v = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--transcribe") { v.transcribe = true; continue; }
    if (argv[i] === "--help") { v.help = true; continue; }
    if (!argv[i].startsWith("--") || !argv[i + 1] || argv[i + 1].startsWith("--")) {
      throw new Error("Argumentos incorrectos. Use --help.");
    }
    v[argv[i].slice(2)] = argv[++i];
  }
  return v;
}

function obligatorio(condicion, mensaje) { if (!condicion) throw new Error(mensaje); }

async function respuestaApi(base, token, ruta, method = "GET", data) {
  const respuesta = await fetch(new URL(ruta, base), {
    method,
    headers: { Authorization: "Bearer " + token, ...(data ? { "content-type": "application/json" } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(60000),
    redirect: "error",
  });
  const json = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    throw new Error("ACTA PRO (" + respuesta.status + "): " + String(json.error ?? "Solicitud rechazada").slice(0, 240));
  }
  return json;
}

async function descargarAudio(url) {
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(300000) });
  obligatorio(respuesta.ok && respuesta.body, "PLAUD no entrego audio descargable.");
  const longitud = Number(respuesta.headers.get("content-length") ?? 0);
  obligatorio(!longitud || longitud <= LIMITE_BYTES, "Audio demasiado grande para este piloto (maximo 45 MiB).");
  const piezas = [];
  let bytes = 0;
  for await (const pieza of respuesta.body) {
    bytes += pieza.length;
    if (bytes > LIMITE_BYTES) {
      await respuesta.body.cancel().catch(() => {});
      throw new Error("Audio demasiado grande para este piloto (maximo 45 MiB).");
    }
    piezas.push(pieza);
  }
  obligatorio(bytes > 0, "El audio sincronizado esta vacio.");
  return { audio: Buffer.concat(piezas), tipo: respuesta.headers.get("content-type")?.split(";")[0] ?? "audio/mpeg" };
}

async function autenticar() {
  if (process.env.ACTA_PRO_ACCESS_TOKEN) return process.env.ACTA_PRO_ACCESS_TOKEN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const email = process.env.ACTA_PRO_EMAIL;
  const password = process.env.ACTA_PRO_PASSWORD;
  obligatorio(url && key && email && password,
    "Configure ACTA_PRO_ACCESS_TOKEN o ACTA_PRO_EMAIL/ACTA_PRO_PASSWORD junto con NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  obligatorio(!error && data.session?.access_token, "No se pudo iniciar sesion docente en Supabase.");
  return data.session.access_token;
}

export async function importar(argv) {
  const args = parametros(argv);
  if (args.help) {
    console.log("Uso: npm run plaud:import:cli -- --meeting <UUID> --file <ID_PLAUD> --seconds <duracion> [--transcribe] [--session <UUID>]");
    console.log("Requiere PLAUD CLI autenticado, ACTA_PRO_URL, NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
    console.log("Autenticacion ACTA PRO: ACTA_PRO_ACCESS_TOKEN o ACTA_PRO_EMAIL + ACTA_PRO_PASSWORD.");
    console.log("--transcribe: autoriza una llamada real a Deepgram, que puede generar costes.");
    return;
  }
  obligatorio(/^[0-9a-f-]{36}$/i.test(args.meeting ?? ""), "Falta --meeting UUID valido.");
  obligatorio(/^[\w-]{8,128}$/.test(args.file ?? ""), "Falta --file con ID valido de PLAUD.");
  const segundos = Number(args.seconds);
  obligatorio(Number.isFinite(segundos) && segundos > 0 && segundos <= 43200,
    "Falta --seconds con duracion real en segundos (maximo 43200).");
  const base = process.env.ACTA_PRO_URL;
  obligatorio(base && /^https?:\/\//.test(base), "Configure ACTA_PRO_URL (instancia de pruebas de ACTA PRO).");
  obligatorio(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    "Configure las dos variables publicas de Supabase correspondientes a esa instancia.");
  // Evitar cargar datos de prueba en produccion por equivocacion.
  obligatorio(process.env.ACTA_PRO_PILOT_CONFIRMED === "yes",
    "Configure ACTA_PRO_PILOT_CONFIRMED=yes tras comprobar que la reunion es ficticia o cuenta con consentimiento.");
  const token = await autenticar();
  const idem = "plaud-cli-" + createHash("sha256").update(args.meeting + ":" + args.file).digest("hex");
  if (args.session) {
    obligatorio(args.transcribe && /^[a-f0-9-]{36}$/i.test(args.session), "Continuar requiere --session UUID y --transcribe.");
    const { session } = await respuestaApi(base, token, "/api/capture/sessions/" + args.session);
    obligatorio(session.meeting_id === args.meeting && session.idempotency_key === idem &&
      session.state === "transcribing" && session.audio_sha256 && !session.provider,
      "La captura no corresponde al archivo indicado o ya tiene una solicitud de proveedor.");
    return transcribir(base, token, session.id);
  }
  console.log("Consultando PLAUD CLI...");
  const audioUrl = await obtenerEnlace(args.file);
  const { audio, tipo } = await descargarAudio(audioUrl);
  const huella = createHash("sha256").update(audio).digest("hex");
  console.log("Audio recibido de PLAUD:", audio.length, "bytes. La URL temporal no se muestra.");
  const { session: sesion } = await respuestaApi(base, token, "/api/capture/sessions", "POST", {
    meetingId: args.meeting, source: "archivo", idempotencyKey: idem,
  });
  console.log("Sesion ACTA PRO:", sesion.id, "(fuente: archivo importado, NO Bluetooth).");
  if (sesion.state !== "disconnected") {
    throw new Error("Sesion ya iniciada en estado " + sesion.state + ". No repetir la importacion: revisar su estado.");
  }
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/recording", "POST", { action: "start" });
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/recording", "POST", {
    action: "stop", duracionSegundos: segundos,
  });
  const destino = await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/audio", "POST");
  obligatorio(destino.bucket === "acta-audio-recovery" && destino.path && destino.token,
    "El destino de almacenamiento no coincide con el contrato.");
  const { createClient } = await import("@supabase/supabase-js");
  const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const { error } = await storage.storage.from(destino.bucket).uploadToSignedUrl(
    destino.path, destino.token, audio, { contentType: tipo.startsWith("audio/") ? tipo : "audio/mpeg" },
  );
  obligatorio(!error, "Fallo la transferencia privada de audio: " + (error?.message ?? ""));
  await respuestaApi(base, token, "/api/capture/sessions/" + sesion.id + "/audio", "PATCH", {
    bytes: audio.length, sha256: huella,
  });
  console.log("Audio privado transferido. Sesion:", sesion.id);
  if (args.transcribe) return transcribir(base, token, sesion.id);
  console.log("Para autorizar Deepgram, repita el comando con --session", sesion.id, "--transcribe.");
}

async function transcribir(base, token, id) {
  const resultado = await respuestaApi(base, token, "/api/capture/sessions/" + id + "/transcription",
    "POST", { proveedor: "deepgram" });
  obligatorio(resultado.estado === "completed" && resultado.intervenciones > 0,
    "El proveedor procesó el audio sin entregar una transcripción utilizable. Revise la sesión antes de otra solicitud.");
  console.log("Transcripcion recibida. Sesion:", id, "Intervenciones:", resultado.intervenciones);
  console.log("Abra ACTA PRO -> reunion -> identificacion de hablantes -> generar acta y PDF.");
}

const entrada = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (entrada) importar(process.argv.slice(2)).catch(e => { console.error("Importacion detenida:", e.message); process.exitCode = 1; });
