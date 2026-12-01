#!/usr/bin/env node
/**
 * Lanzador del agente de PLAUD contra el ACTA PRO de producción.
 *
 * ## Qué problema resuelve
 *
 * El agente necesita seis datos y ninguno es un secreto: la dirección de ACTA
 * PRO, el correo del docente, el proyecto de Supabase con su clave
 * **publicable** —la misma que el navegador recibe en cada visita— y los dos
 * identificadores de vinculación personal. Tecleados a mano en cada ejecución
 * son seis variables de entorno que acaban en el historial de PowerShell.
 *
 * Este lanzador los lee de `.env.agente.local`, que `.gitignore` excluye, y
 * arranca el agente heredando el terminal, de modo que la contraseña se puede
 * teclear oculta. **La contraseña no se guarda en ese archivo ni en ninguno.**
 *
 * ## Uso
 *
 *   node scripts/plaud-produccion.mjs --sincronizar
 *   node scripts/plaud-produccion.mjs --importar
 *
 * La primera vez pide la contraseña. Después reutiliza el resguardo de
 * renovación que el agente guarda en el perfil del usuario, así que una
 * sincronización periódica no vuelve a preguntar.
 *
 * ## Lo que NO hace
 *
 * No usa la clave de servicio, no acuña sesiones en nombre de nadie y no toca
 * la configuración del sitio desplegado. Si `ACTA_PRO_URL` apunta a un
 * servidor local, ese servidor es el que debe tener el entorno de producción
 * inyectado; este guion no lo inyecta ni lo modifica.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = join(RAIZ, ".env.agente.local");

const EXIGIDAS = [
  "ACTA_PRO_URL",
  "ACTA_PRO_EMAIL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "ACTA_PLAUD_ACCOUNT_ID",
  "ACTA_PLAUD_TEACHER_ID",
];

if (!existsSync(CONFIG)) {
  console.error(
    `\n  Falta ${CONFIG}\n\n` +
      "  Cree ese archivo con una línea por dato:\n\n" +
      EXIGIDAS.map((k) => "    " + k + "=…").join("\n") +
      "\n\n  Ninguno es secreto. La contraseña NO va en este archivo: se teclea\n" +
      "  al ejecutar, oculta, y no se guarda.\n",
  );
  process.exit(1);
}

const config = {};
for (const linea of readFileSync(CONFIG, "utf8").split(/\r?\n/)) {
  const texto = linea.trim();
  if (!texto || texto.startsWith("#")) continue;
  const corte = texto.indexOf("=");
  if (corte < 1) continue;
  config[texto.slice(0, corte).trim()] = texto.slice(corte + 1).trim().replace(/^["']|["']$/g, "");
}

const faltan = EXIGIDAS.filter((k) => !config[k] && !process.env[k]);
if (faltan.length) {
  console.error(`\n  Faltan en ${CONFIG}: ${faltan.join(", ")}\n`);
  process.exit(1);
}

// Una contraseña en el archivo de configuración es exactamente lo que se
// quería evitar, así que se rechaza en lugar de usarla en silencio.
if (config.ACTA_PRO_PASSWORD) {
  console.error(
    `\n  Hay una contraseña en ${CONFIG}. Quítela: el agente la pide oculta\n` +
      "  al ejecutarse y guarda solo un resguardo de renovación.\n",
  );
  process.exit(1);
}

const argumentos = process.argv.slice(2);
if (!argumentos.some((a) => a === "--sincronizar" || a === "--importar")) {
  console.error("\n  Use --sincronizar, --importar, o las dos.\n");
  process.exit(1);
}

console.log(`\n  ACTA PRO:   ${config.ACTA_PRO_URL}`);
console.log(`  docente:    ${config.ACTA_PRO_EMAIL.replace(/^(.{2}).*(@.*)$/, "$1***$2")}`);
console.log(`  Supabase:   ${new URL(config.NEXT_PUBLIC_SUPABASE_URL).host}`);
console.log(`  cuenta PLAUD: ${config.ACTA_PLAUD_ACCOUNT_ID.slice(0, 8)}…`);

const agente = spawn(process.execPath, [join(RAIZ, "scripts", "plaud-cloud-agent.mjs"), ...argumentos], {
  cwd: RAIZ,
  // Heredar el terminal es el punto: sin esto la contraseña no se puede
  // teclear oculta y el agente lo rechazaría, con razón.
  stdio: "inherit",
  // El archivo de configuración **manda** sobre el entorno ambiente. Al revés,
  // una variable vieja que siguiera en la sesión de PowerShell —un
  // `ACTA_PRO_URL` de una prueba anterior, por ejemplo— apuntaría el agente a
  // otro sitio sin que nada lo avisara.
  env: { ...process.env, ...config, ACTA_PRO_PASSWORD: "" },
});
// `exitCode` y no `process.exit`: el hijo deja el terminal en modo crudo
// mientras lee la contraseña, y salir a la fuerza con ese descriptor a medio
// cerrar es lo que abortaba con `UV_HANDLE_CLOSING` en Windows.
agente.on("exit", (codigo) => {
  process.exitCode = codigo ?? 1;
});
