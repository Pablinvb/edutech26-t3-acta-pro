#!/usr/bin/env node
/**
 * Companion local de PLAUD Cloud. Solo escucha en loopback.
 * NUNCA colocar detras de Netlify ni exponer en 0.0.0.0.
 * Cuenta PLAUD: sesion del CLI oficial en el equipo del usuario.
 * ACTA PRO: sesion docente Supabase y consentimiento verificados por el servidor.
 */
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ejecutar = promisify(execFile);
const PUERTO = 3190;
const MAX_BODY = 4096;
const clave = randomBytes(24).toString("hex");
const origen = new URL(process.env.ACTA_PRO_URL || "http://127.0.0.1:3188").origin;
const importar = resolve(dirname(fileURLToPath(import.meta.url)), "plaud-cli-import.mjs");
let importacionActiva = false;

function contestar(res, estado, valor, extra = {}) {
  res.writeHead(estado, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", ...extra });
  res.end(JSON.stringify(valor));
}
function autorizar(req) {
  const origenCliente = req.headers.origin;
  if (origenCliente !== origen) return false;
  const recibido = req.headers["x-actapro-bridge-key"];
  if (typeof recibido !== "string" || recibido.length !== clave.length) return false;
  return timingSafeEqual(Buffer.from(recibido), Buffer.from(clave));
}
async function cuerpo(req) {
  let resultado = "";
  for await (const fragmento of req) {
    resultado += fragmento;
    if (Buffer.byteLength(resultado) > MAX_BODY) throw new Error("Solicitud demasiado grande.");
  }
  return JSON.parse(resultado);
}

const servidor = createServer(async (req, res) => {
  const solicitudOrigen = req.headers.origin;
  if (solicitudOrigen !== origen) return contestar(res, 403, { error: "Origen no autorizado." });
  const cors = { "access-control-allow-origin": origen, "vary": "Origin",
    "access-control-allow-headers": "content-type,x-actapro-bridge-key",
    "access-control-allow-methods": "GET,POST,OPTIONS" };
  if (req.method === "OPTIONS") return contestar(res, 204, {}, cors);
  if (!autorizar(req)) return contestar(res, 401, { error: "Clave del puente incorrecta." }, cors);
  try {
    if (req.method === "GET" && req.url === "/health") {
      return contestar(res, 200, { connected: true, mode: "plaud-cloud-local", live: false }, cors);
    }
    if (req.method === "GET" && req.url === "/recordings") {
      const { stdout } = await ejecutar("plaud", ["files", "--page", "1", "--page-size", "20"],
        { timeout: 30000, maxBuffer: 200000, windowsHide: true, shell: process.platform === "win32" });
      // Solo IDs, nunca nombres, URL ni texto de las grabaciones.
      const ids = [...new Set(stdout.match(/\bf_[a-f0-9]{32}\b/g) ?? [])];
      return contestar(res, 200, { ids, totalVisible: ids.length,
        note: "Solo aparecen archivos ya sincronizados. Verifique la duracion en PLAUD." }, cors);
    }
    if (req.method === "POST" && req.url === "/import") {
      if (importacionActiva) return contestar(res, 409, { error: "Ya hay una importacion en curso." }, cors);
      const datos = await cuerpo(req);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(datos.meetingId || "") ||
          !/^f_[a-f0-9]{32}$/.test(datos.fileId || "") ||
          !(typeof datos.seconds === "number" && Number.isFinite(datos.seconds) && datos.seconds > 0 && datos.seconds <= 43200) ||
          datos.confirmedConsent !== true) {
        return contestar(res, 400, { error: "Datos invalidos o falta confirmar el consentimiento." }, cors);
      }
      if (process.env.ACTA_PRO_PILOT_CONFIRMED !== "yes") {
        return contestar(res, 503, { error: "Habilite el piloto en el entorno local; no se ha importado nada." }, cors);
      }
      importacionActiva = true;
      try {
        const { stdout } = await ejecutar(process.execPath, [importar, "--meeting", datos.meetingId,
          "--file", datos.fileId, "--seconds", String(datos.seconds)], {
            timeout: 7 * 60 * 1000, maxBuffer: 200000, windowsHide: true,
            env: process.env,
          });
        // No retornar stdout completo. Puede incluir informacion del sistema local.
        const sessionId = /Sesion ACTA PRO:\s*([a-f0-9-]{36})/i.exec(stdout)?.[1] ??
          /Audio privado transferido\. Sesion:\s*([a-f0-9-]{36})/i.exec(stdout)?.[1];
        if (!sessionId) return contestar(res, 502,
          { error: "La importacion finalizo sin identificador verificable; revise el estado de la reunion." }, cors);
        return contestar(res, 200, { imported: true, sessionId, transcribed: false }, cors);
      } catch {
        return contestar(res, 502, { error: "La importacion no se completo. Compruebe la captura existente antes de repetir." }, cors);
      } finally {
        importacionActiva = false;
      }
    }
    return contestar(res, 404, { error: "Operacion inexistente." }, cors);
  } catch {
    return contestar(res, 502, { error: "PLAUD CLI no respondio. Compruebe que inicio sesion con 'plaud login'." }, cors);
  }
});
servidor.listen(PUERTO, "127.0.0.1", () => {
  console.log("Puente PLAUD Cloud local disponible en http://127.0.0.1:" + PUERTO);
  console.log("Origen permitido:", origen);
  console.log("Clave temporal para ACTA PRO:", clave);
  console.log("Nunca publique esta clave. Cierre la terminal al terminar.");
});
