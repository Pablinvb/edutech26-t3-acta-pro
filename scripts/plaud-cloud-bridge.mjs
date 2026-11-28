#!/usr/bin/env node
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { ejecutarCli, descargarAudio, enlaceDePlaud } from "./plaud-cli-import.mjs";
import { grabacionesDelCli } from "./plaud-cloud-parse.mjs";

const clave = process.env.ACTA_PLAUD_BRIDGE_KEY;
if (!/^[a-f0-9]{64}$/.test(clave ?? "")) throw new Error("Configure la clave privada del puente de desarrollo.");
const puerto = 3190;
function json(res, status, data) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}

createServer(async (req, res) => {
  const key = req.headers["x-actapro-bridge-key"];
  if (req.headers.host !== "127.0.0.1:3190" || req.headers.origin || typeof key !== "string" ||
      !/^[a-f0-9]{64}$/.test(key) || !timingSafeEqual(Buffer.from(key), Buffer.from(clave))) {
    return json(res, 403, { error: "Acceso denegado." });
  }
  if (req.method !== "GET") return json(res, 405, { error: "Método no permitido." });
  const url = new URL(req.url, "http://127.0.0.1:3190");
  try {
    if (url.pathname === "/recordings") {
      const page = Number(url.searchParams.get("page") ?? 1);
      if (!Number.isInteger(page) || page < 1 || page > 1000) return json(res, 400, { error: "Página inválida." });
      const salida = await ejecutarCli(["files", "--page", String(page), "--page-size", "20"]);
      const recordings = grabacionesDelCli(salida);
      return json(res, 200, { recordings, hasNext: recordings.length === 20 && page < 1000 });
    }
    const file = /^\/audio\/(f_[a-f0-9]{32})$/.exec(url.pathname);
    if (file) {
      const urlAudio = enlaceDePlaud(await ejecutarCli(["audio", file[1]]));
      const { audio, tipo } = await descargarAudio(urlAudio);
      res.writeHead(200, { "content-type": tipo, "content-length": audio.length, "cache-control": "no-store" });
      return res.end(audio);
    }
    return json(res, 404, { error: "Ruta inexistente." });
  } catch (error) {
    if ([413, 415].includes(error?.status)) return json(res, error.status, { error: error.message });
    return json(res, 502, { error: "PLAUD no pudo entregar los datos. Comprueba la sincronización y la sesión del CLI." });
  }
}).listen(puerto, "127.0.0.1", () => console.log("Puente PLAUD Cloud disponible en 127.0.0.1:3190."));
