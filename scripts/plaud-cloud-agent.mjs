#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { leerOculto } from "./entrada-oculta.mjs";
import { ejecutarCli, descargarAudio, enlaceDePlaud } from "./plaud-cli-import.mjs";
import { grabacionesDelCli } from "./plaud-cloud-parse.mjs";
import { respuestaApi, subirArchivo } from "../src/lib/plaud/upload.mjs";

/**
 * Agente local de PLAUD Cloud.
 *
 * ## Qué problema resuelve, y por qué no hay nada mejor
 *
 * PLAUD **no ofrece** ninguna vía oficial para que un servidor remoto lea las
 * grabaciones de una cuenta personal. Está comprobado contra su documentación:
 * su especificación de autenticación describe un token de socio y un token por
 * `user_id` que el socio asigna —pensados para emparejar dispositivos y
 * **subir** audio, no para leer lo que ya hay en una cuenta—, y su Enterprise
 * API es de workspace de equipo, en beta privada. No hay endpoints de
 * autorización para terceros, ni scopes, ni registro de `redirect_uri`.
 *
 * Lo único que puede hablar con la cuenta es el CLI oficial, autenticado en el
 * equipo de la persona. Así que la pieza que falta tiene que vivir aquí.
 *
 * ## Qué hace distinto del puente anterior
 *
 * El puente abría un servidor en `127.0.0.1:3190` y **esperaba** que ACTA PRO
 * lo llamara. Eso solo funciona con ACTA PRO corriendo en el mismo equipo, y es
 * exactamente por lo que la versión desplegada no podía usarlo.
 *
 * Este agente no escucha nada. **Solo hace conexiones salientes**: lee el
 * catálogo del CLI, lo publica en ACTA PRO, pregunta qué importaciones se han
 * pedido y sube el audio de esas. Ningún puerto abierto, ninguna sesión de
 * PLAUD expuesta a Internet, y funciona con ACTA PRO desplegado en cualquier
 * sitio.
 *
 * La consecuencia que importa: el docente ve su catálogo **desde cualquier
 * equipo**, con el agente encendido o no, porque lo que mira es lo que el
 * agente publicó. El agente solo hace falta para sincronizar y para traer audio.
 *
 * ## Qué sigue necesitando intervención local
 *
 * Esto, y conviene no disimularlo: hace falta un equipo con la sesión del CLI
 * de PLAUD iniciada, y que el agente se ejecute cada cierto tiempo. No es una
 * integración en la nube; es la alternativa más cercana que las condiciones de
 * PLAUD permiten hoy sin ingeniería inversa.
 *
 * ## Uso
 *
 *   $env:ACTA_PRO_URL="https://acta-pro.netlify.app"
 *   $env:ACTA_PRO_EMAIL="docente@institucion"      # o ACTA_PRO_ACCESS_TOKEN
 *   $env:ACTA_PRO_PASSWORD="..."
 *   node scripts/plaud-cloud-agent.mjs --sincronizar
 *   node scripts/plaud-cloud-agent.mjs --importar     # trae lo que se haya pedido
 *
 *   # trae el resumen y la transcripción diarizada que PLAUD ya tiene hechos
 *   node scripts/plaud-cloud-agent.mjs --importar-resumen \n *     --archivo f_01a2… --reunion ec6beaf6-… --captura 4e501db5-…
 *
 * Ninguna credencial se imprime. El enlace temporal del audio de PLAUD tampoco.
 */

const TOPE_BYTES = 45 * 1024 * 1024;

function argumento(nombre) {
  return process.argv.includes("--" + nombre);
}

/**
 * Un fallo detiene el agente, pero **lanzando**, no con `process.exit`.
 *
 * El motivo es concreto y se vio en Windows: salir con `process.exit` mientras
 * la entrada estándar está en modo crudo deja un descriptor de libuv a medio
 * cerrar, y Node aborta con `Assertion failed: !(handle->flags &
 * UV_HANDLE_CLOSING)`. Ese aborto tapaba el error de verdad. Lanzando, el
 * cierre ordenado ocurre antes de que el proceso termine.
 */
class FalloDelAgente extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.name = "FalloDelAgente";
    this.esPropio = true;
  }
}

function exigir(condicion, mensaje) {
  if (!condicion) throw new FalloDelAgente(mensaje);
}

/**
 * El texto de un error, sin arrastrar nada que no deba verse.
 *
 * Los errores de red de este agente pueden traer el enlace temporal de PLAUD,
 * que es una credencial de un solo uso. Se recortan las URL con parámetros
 * antes de imprimir nada, y así se puede mostrar el motivo real en lugar del
 * «revise sesión y conexión» que no decía nada.
 */
function mensajeSeguro(error) {
  const texto = error instanceof Error ? error.message : String(error);
  return texto.replace(/https?:\/\/[^\s]+/g, (url) => {
    try {
      const u = new URL(url);
      return u.origin + u.pathname + (u.search ? "?<parámetros omitidos>" : "");
    } catch {
      return "<url omitida>";
    }
  });
}

/**
 * Dónde se guarda el resguardo de sesión, y qué se guarda exactamente.
 *
 * Se guarda **solo el token de renovación**, nunca la contraseña y nunca el
 * token de acceso. El de renovación sirve para pedir sesiones nuevas sin volver
 * a preguntar nada, que es lo que hace viable una sincronización periódica; y
 * Supabase lo rota en cada uso, de modo que un resguardo robado deja de valer
 * en cuanto el agente vuelve a ejecutarse.
 *
 * Vive fuera del repositorio, en el perfil del usuario, para que no pueda
 * acabar en un commit por descuido.
 */
function rutaDelResguardo() {
  const base = process.env.LOCALAPPDATA ?? process.env.XDG_STATE_HOME ?? homedir();
  return join(base, "acta-pro", "agente-plaud", "sesion.json");
}

/**
 * Restringe el archivo a su dueño.
 *
 * `chmod` basta en Unix. En Windows no hace nada útil, así que se usa `icacls`:
 * se rompe la herencia y se concede acceso solo al usuario actual. Si la orden
 * no está disponible no se interrumpe el trabajo, pero **se advierte**, porque
 * un resguardo legible por cualquiera del equipo no es lo que se prometió.
 */
function restringirAlDueno(ruta) {
  try {
    chmodSync(ruta, 0o600);
  } catch { /* sin efecto en Windows */ }
  if (process.platform !== "win32") return;
  try {
    execFileSync("icacls", [ruta, "/inheritance:r", "/grant:r", `${process.env.USERNAME}:F`], {
      stdio: "ignore",
    });
  } catch {
    console.warn("  aviso: no se pudo restringir el resguardo de sesión a su usuario.");
  }
}

function leerResguardo(correo, proyecto) {
  try {
    const datos = JSON.parse(readFileSync(rutaDelResguardo(), "utf8"));
    if (datos.correo !== correo || datos.proyecto !== proyecto) return null;
    return typeof datos.renovacion === "string" && datos.renovacion ? datos.renovacion : null;
  } catch {
    return null;
  }
}

function guardarResguardo(correo, proyecto, renovacion) {
  try {
    const ruta = rutaDelResguardo();
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, JSON.stringify({ correo, proyecto, renovacion }, null, 2), { mode: 0o600 });
    restringirAlDueno(ruta);
  } catch {
    // Que no se pueda guardar no es motivo para abortar: solo significa que la
    // próxima ejecución volverá a pedir la contraseña.
    console.warn("  aviso: no se pudo guardar el resguardo de sesión.");
  }
}

/**
 * Pide la contraseña por el terminal, sin eco.
 *
 * La mecánica vive en `scripts/entrada-oculta.mjs`, separada precisamente
 * porque el defecto anterior —`readline` con el eco silenciado, que colaba
 * caracteres de control dentro de la contraseña— era invisible a las pruebas
 * al estar enredado con la entrada estándar. Ahora se puede probar.
 */
async function contrasenaDelTerminal(correo) {
  try {
    return await leerOculto([
      `\n  Contraseña de ACTA PRO para ${correo}`,
      "  (no se mostrará al teclear; pulse Intro al terminar)",
    ]);
  } catch (fallo) {
    throw new FalloDelAgente(mensajeSeguro(fallo));
  }
}

/**
 * La sesión de ACTA PRO con la que el agente se autentica.
 *
 * Es la del **propio docente**, no una cuenta de servicio: así el servidor
 * aplica las mismas reglas que si hubiera entrado por el navegador, y el
 * catálogo que se publica queda atado a su identidad. No se usa nunca la clave
 * de servicio: un agente en el equipo de alguien no debe tenerla, y acuñar una
 * sesión ajena con ella sería suplantación, no autenticación.
 *
 * Cuatro formas de llegar a la sesión, en este orden:
 *
 * 1. `ACTA_PRO_ACCESS_TOKEN`, para ejecución desatendida.
 * 2. El **resguardo de renovación** guardado en una ejecución anterior. Es lo
 *    que permite sincronizar cada media hora sin preguntar nada.
 * 3. `ACTA_PRO_PASSWORD`, que sigue admitiéndose por compatibilidad.
 * 4. La contraseña **teclada en el terminal**, que es la que no deja rastro.
 */
async function sesionDeActaPro() {
  const base = process.env.ACTA_PRO_URL;
  exigir(base, "Defina ACTA_PRO_URL con la dirección de ACTA PRO.");

  const destino = new URL(base);
  exigir(destino.protocol === "https:" || (destino.protocol === "http:" && ["localhost","127.0.0.1"].includes(destino.hostname)), "Se requiere HTTPS fuera del equipo.");
  const yaTengo = process.env.ACTA_PRO_ACCESS_TOKEN;
  if (yaTengo) return { base, token: yaTengo };

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const clave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const correo = process.env.ACTA_PRO_EMAIL;
  exigir(
    url && clave && correo,
    "Defina ACTA_PRO_ACCESS_TOKEN, o bien NEXT_PUBLIC_SUPABASE_URL, " +
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY y ACTA_PRO_EMAIL.",
  );

  const auth = createClient(url, clave, { auth: { persistSession: false } });
  const proyecto = new URL(url).host;

  // Primero el resguardo. Si sigue siendo válido, no se pregunta nada.
  const renovacion = leerResguardo(correo, proyecto);
  if (renovacion) {
    const { data, error } = await auth.auth.refreshSession({ refresh_token: renovacion });
    if (!error && data.session) {
      // Supabase rota el token de renovación: hay que guardar el nuevo o la
      // próxima ejecución volverá a pedir la contraseña.
      guardarResguardo(correo, proyecto, data.session.refresh_token);
      console.log("  sesión renovada sin pedir contraseña");
      return { base, token: data.session.access_token };
    }
    console.log("  el resguardo de sesión caducó; hace falta la contraseña");
  }

  const contrasena = process.env.ACTA_PRO_PASSWORD || (await contrasenaDelTerminal(correo));

  const { data, error } = await auth.auth.signInWithPassword({ email: correo, password: contrasena });
  if (error || !data?.session) {
    // Se dice el motivo **real**. El mensaje genérico de antes hacía parecer
    // que la contraseña estaba mal cuando el fallo podía ser otro, y eso
    // llevaba a teclearla una y otra vez sin razón.
    const codigo = error?.code ? ` [${error.code}]` : "";
    // La longitud de lo capturado es el dato que distingue una contraseña
    // equivocada de una captura corrompida. Se muestra solo al fallar.
    throw new FalloDelAgente(
      `No se pudo iniciar sesión en ACTA PRO: ${error?.message ?? "no se obtuvo sesión"}${codigo}\n` +
        `  proyecto: ${proyecto}\n` +
        `  se capturaron ${[...contrasena].length} caracteres de contraseña`,
    );
  }
  if (data.session.refresh_token) guardarResguardo(correo, proyecto, data.session.refresh_token);
  return { base, token: data.session.access_token };
}

/** Lee el catálogo del CLI oficial y lo publica en ACTA PRO. */
async function sincronizar({ base, token }) {
  const paginas = [];
  for (let pagina = 1; pagina <= 5; pagina += 1) {
    const salida = await ejecutarCli(["files", "--page", String(pagina), "--page-size", "20"]);
    const grabaciones = grabacionesDelCli(salida);
    paginas.push(...grabaciones);
    // El CLI no dice cuántas hay; una página incompleta es la última.
    if (grabaciones.length < 20) break;
  }

  const recordings = paginas.map((r) => ({
    fileId: r.id,
    title: r.title,
    // El listado del CLI da la fecha sin hora. Se guarda como el instante de
    // ese día a medianoche UTC, que basta para ordenar, y se dice así en lugar
    // de inventar una hora que no consta.
    recordedAt: r.date ? new Date(r.date + "T00:00:00.000Z").toISOString() : null,
    seconds: r.seconds ?? null,
  }));

  const respuesta = await respuestaApi(base, token, "/api/plaud/catalogue", "PUT", { recordings });
  console.log(`  catálogo publicado: ${respuesta.guardadas} grabación(es)`);
  return recordings.length;
}

/** Trae el audio de las grabaciones que el docente haya pedido importar. */
async function importarPendientes({ base, token }) {
  const { recordings } = await respuestaApi(base, token, "/api/plaud/catalogue?pendientes=1");
  if (!recordings.length) {
    console.log("  sin importaciones pendientes");
    return 0;
  }
  console.log(`  ${recordings.length} importación(es) pendiente(s)`);

  let hechas = 0;
  let fallidas = 0;
  for (const fila of recordings) {

    try {
      // El enlace de PLAUD es temporal y **no se imprime** en ningún caso.
      const enlace = enlaceDePlaud(await ejecutarCli(["audio", fila.file_id]));
      const { audio, tipo } = await descargarAudio(enlace);
      if (!(audio.length > 0 && audio.length <= TOPE_BYTES)) {
        throw new Error(`el audio mide ${audio.length} bytes y el tope del agente son 45 MiB`);
      }

      const sesion = await subirArchivo({
        base,
        token,
        meetingId: fila.requested_meeting_id,
        fileId: fila.file_id,
        // La duración que PLAUD reporta. Si no consta, se calcula a partir de
        // nada: se rechaza, porque una duración inventada falsea el acta.
        segundos: Number(fila.seconds),
        audio,
        tipo,
      });

      await respuestaApi(base, token, "/api/plaud/catalogue/imported", "POST", {
        resultado: "importada",
        fileId: fila.file_id,
        captureSessionId: sesion,
      });
      console.log("    importación confirmada");
      hechas += 1;
    } catch {
      fallidas += 1;
      const motivo = "Importación pendiente de revisión.";
      // El fallo se informa a ACTA PRO para que el docente lo vea en su
      // pantalla, en lugar de quedarse mirando algo que nunca avanza.
      await respuestaApi(base, token, "/api/plaud/catalogue/imported", "POST", {
        resultado: "fallida",
        fileId: fila.file_id,
        motivo,
      }).catch(() => undefined);
      console.error(motivo);
    }
  }
  if (fallidas) throw new Error("Una o más importaciones requieren revisión.");
  return hechas;
}

/**
 * Trae a ACTA PRO el contenido que PLAUD ya tiene hecho de una grabación.
 *
 * ## Qué resuelve
 *
 * La diarización de Deepgram puede fallar, y en la reunión del 30 de noviembre
 * falló del todo: cinco intervenciones y dos voces para 134 minutos con nueve
 * personas presentes. PLAUD, sobre el mismo audio, tiene 1396 intervenciones y
 * diez voces, hechas en el dispositivo.
 *
 * Esto lo trae. **No cuesta nada**: el resumen y la transcripción ya existen en
 * la cuenta, y el CLI solo los descarga. No se pide ninguna transcripción nueva
 * ni se llama a ningún proveedor de pago.
 *
 * ## Qué no hace
 *
 * No toca los segmentos de Deepgram, que siguen siendo la evidencia original
 * con su propia procedencia. Y no decide quién es cada interlocutor: PLAUD
 * numera voces, y ponerles nombre lo hace la persona en la pantalla.
 *
 * El servidor es quien analiza el texto, no este agente: así una versión vieja
 * del agente no puede depositar una estructura que el servidor no entienda.
 */
async function importarResumen({ base, token }, fileId, meetingId, captureId) {
  const limpiar = (texto) => texto.replace(/[[0-9;]*m/g, "");

  // Las piezas se piden por separado porque PLAUD puede tener unas y no otras:
  // una grabación recién subida tiene audio y todavía no resumen.
  const pieza = async (args) => {
    try {
      return limpiar(await ejecutarCli(args));
    } catch {
      return null;
    }
  };

  const detalles = await pieza(["file", fileId]);
  const resumenJson = await pieza(["summary", fileId, "--json"]);
  const transcripcion = await pieza(["transcript", fileId, "--polished"]);
  const esquema = await pieza(["transcript", fileId, "--block", "outline"]);

  // El JSON del resumen se manda **crudo**: lo analiza el servidor. Así este
  // agente no necesita conocer la forma de la respuesta de PLAUD, y una
  // versión vieja del agente no puede depositar algo mal interpretado.
  if (!resumenJson && !transcripcion && !esquema) {
    throw new Error("PLAUD no entregó resumen, transcripción ni esquema de esa grabación.");
  }

  // Los metadatos salen de `plaud file`, que los imprime como texto.
  const dato = (etiqueta) =>
    detalles ? new RegExp("^\s*" + etiqueta + ":\s*(.+)$", "im").exec(detalles)?.[1]?.trim() ?? null : null;

  const duracion = dato("duration");
  const segundos = duracion
    ? (() => {
        const h = /(d+)s*h/.exec(duracion);
        const m = /(d+)s*m/.exec(duracion);
        const total = (h ? Number(h[1]) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0);
        return total > 0 ? total : null;
      })()
    : null;
  const inicio = dato("start_at") ?? dato("created_at");

  const respuesta = await respuestaApi(base, token, "/api/plaud/notes", "POST", {
    meetingId,
    fileId,
    // La captura ata el resumen al audio por su huella. Sin ella la
    // procedencia quedaría a medias: el acta no podría demostrar de qué
    // grabación salió.
    captureSessionId: captureId ?? undefined,
    title: dato("name") ?? undefined,
    recordedAt: inicio ? new Date(inicio + (inicio.endsWith("Z") ? "" : "Z")).toISOString() : undefined,
    durationSeconds: segundos ?? undefined,
    deviceSerial: dato("serial_number") ?? undefined,
    summaryJson: resumenJson ?? undefined,
    transcriptText: transcripcion ?? undefined,
    outlineText: esquema ?? undefined,
  });

  console.log("  intervenciones importadas: " + respuesta.intervenciones);
  console.log("  voces diferenciadas:       " + respuesta.voces.length);
  console.log("  bloques temáticos:         " + respuesta.bloques);
  console.log("  secciones del resumen:     " + respuesta.secciones);
  console.log("  tareas del resumen:        " + respuesta.tareas);
  return respuesta;
}

async function main() {
  const sincroniza = argumento("sincronizar");
  const importa = argumento("importar");
  const resumen = argumento("importar-resumen");
  exigir(
    sincroniza || importa || resumen,
    "Use --sincronizar, --importar o --importar-resumen.",
  );

  // `--importar-resumen` necesita saber qué grabación y a qué reunión: no se
  // adivina ninguna de las dos cosas, porque atar un resumen a la reunión
  // equivocada falsearía su procedencia.
  const valor = (nombre) => {
    const i = process.argv.indexOf("--" + nombre);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const archivo = valor("archivo");
  const reunionDestino = valor("reunion");
  const captura = valor("captura");
  if (resumen) {
    exigir(
      /^f_[a-f0-9]{32}$/.test(archivo ?? ""),
      "Indique --archivo f_… con el identificador de la grabación en PLAUD.",
    );
    exigir(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reunionDestino ?? ""),
      "Indique --reunion con el identificador de la reunión de ACTA PRO.",
    );
    exigir(
      captura === undefined ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(captura),
      "--captura, si se indica, debe ser el identificador de una captura.",
    );
  }

  const sesion = await sesionDeActaPro();
  const expectedUser = process.env.ACTA_PLAUD_ACCOUNT_ID;
  const expectedTeacher = process.env.ACTA_PLAUD_TEACHER_ID;
  exigir(expectedUser && expectedTeacher, "Configure la vinculación personal antes de sincronizar.");
  const identity = (await ejecutarCli(["me"])).replace(/\x1b\[[0-9;]*m/g,"");
  const id = /^\s*(?:id|user_id|userId):\s*(\S+)\s*$/im.exec(identity)?.[1];
  exigir(id === expectedUser,"La cuenta del CLI no corresponde al titular autorizado.");
  const auth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {auth:{persistSession:false}});
  const {data,error}=await auth.auth.getUser(sesion.token);
  exigir(!error && data.user?.id === expectedTeacher,"Sesión docente distinta de la autorizada.");
  console.log(`\nAgente PLAUD Cloud · destino ${new URL(sesion.base).host}\n`);

  if (sincroniza) await sincronizar(sesion);
  if (importa) await importarPendientes(sesion);
  if (resumen) await importarResumen(sesion, archivo, reunionDestino, captura);

  console.log("\n  listo\n");
}

main().catch((fallo) => {
  console.error("\n  " + mensajeSeguro(fallo) + "\n");
  // `exitCode` en lugar de `process.exit`: deja que Node cierre la entrada
  // estándar por su cuenta. Salir a la fuerza con el terminal en modo crudo es
  // lo que provocaba el aborto `UV_HANDLE_CLOSING` en Windows, que además
  // tapaba este mismo mensaje.
  process.exitCode = 1;
});
