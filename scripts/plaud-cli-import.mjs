#!/usr/bin/env node
/**
 * Piloto real: PLAUD CLI oficial -> descarga autorizada -> ACTA PRO.
 * No usa el SDK Embedded ni simula una conexion BLE.
 * Requiere audio sincronizado, sesion docente Supabase y consentimiento.
 */
import { claveArchivo, subirArchivo, obligatorio, respuestaApi } from "../src/lib/plaud/upload.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { delimiter, join, resolve } from "node:path";
import { existsSync } from "node:fs";

const ejecutar = promisify(execFile);
const LIMITE_BYTES = 45 * 1024 * 1024;

export async function ejecutarCli(argumentos) {
  // npm instala un .cmd en Windows, que execFile no puede ejecutar directamente.
  let programa = "plaud";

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
  return salida.stdout;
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

export function tipoAudioPlaud(audio, cabecera) {
  const mime = (cabecera || "").split(";")[0].trim().toLowerCase();
  const inicio = audio.toString("ascii", 0, 4);
  if (inicio === "RIFF" && audio.toString("ascii", 8, 12) === "WAVE") return "audio/wav";
  if (inicio === "OggS") return "audio/ogg";
  if (audio.toString("ascii", 4, 8) === "ftyp") return "audio/mp4";
  if (audio.subarray(0, 4).toString("hex") === "1a45dfa3") return "audio/webm";
  if (inicio.startsWith("ID3") || (audio[0] === 255 && (audio[1] & 224) === 224 && (audio[1] & 6) !== 0)) return "audio/mpeg";
  if (["audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "audio/webm"].includes(mime)) return mime;
  throw Object.assign(new Error("El formato entregado por PLAUD no está admitido por el almacenamiento."), { status: 415 });
}

export async function descargarAudio(url) {
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(300000) });
  obligatorio(respuesta.ok && respuesta.body, "PLAUD no entrego audio descargable.");
  const longitud = Number(respuesta.headers.get("content-length") ?? 0);
  if (longitud > LIMITE_BYTES) throw Object.assign(new Error("La importación PLAUD admite hasta 45 MiB."), { status: 413 });
  const piezas = [];
  let bytes = 0;
  for await (const pieza of respuesta.body) {
    bytes += pieza.length;
    if (bytes > LIMITE_BYTES) {
      await respuesta.body.cancel().catch(() => {});
      throw Object.assign(new Error("La importación PLAUD admite hasta 45 MiB."), { status: 413 });
    }
    piezas.push(pieza);
  }
  obligatorio(bytes > 0, "El audio sincronizado esta vacio.");
  obligatorio(!longitud || respuesta.headers.get("content-encoding") || bytes === longitud, "PLAUD entregó un audio incompleto.");
  const audio = Buffer.concat(piezas);
  return { audio, tipo: tipoAudioPlaud(audio, respuesta.headers.get("content-type")) };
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
  const idem = claveArchivo(args.meeting, args.file);
  if (args.session) {
    obligatorio(args.transcribe && /^[a-f0-9-]{36}$/i.test(args.session), "Continuar requiere --session UUID y --transcribe.");
    const { session } = await respuestaApi(base, token, "/api/capture/sessions/" + args.session);
    obligatorio(session.meeting_id === args.meeting && session.idempotency_key === idem &&
      session.state === "transcribing" && session.audio_sha256 && !session.provider,
      "La captura no corresponde al archivo indicado o ya tiene una solicitud de proveedor.");
    return transcribir(base, token, session.id);
  }
  console.log("Consultando PLAUD CLI...");
  const audioUrl = enlaceDePlaud(await ejecutarCli(["audio", args.file]));
  const { audio, tipo } = await descargarAudio(audioUrl);
  const id = await subirArchivo({ base, token, meetingId: args.meeting, fileId: args.file, segundos, audio, tipo });
  console.log("Audio privado transferido. Sesion:", id);
  if (args.transcribe) return transcribir(base, token, id);
  console.log("Para autorizar Deepgram, repita el comando con --session", id, "--transcribe.");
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
