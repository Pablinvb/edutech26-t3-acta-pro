#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";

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
 * Ninguna credencial se imprime. El enlace temporal del audio de PLAUD tampoco.
 */

const TOPE_BYTES = 45 * 1024 * 1024;

function argumento(nombre) {
  return process.argv.includes("--" + nombre);
}

function exigir(condicion, mensaje) {
  if (!condicion) {
    console.error("\n  " + mensaje + "\n");
    process.exit(1);
  }
}

/**
 * La sesión de ACTA PRO con la que el agente se autentica.
 *
 * Es la del **propio docente**, no una cuenta de servicio: así el servidor
 * aplica las mismas reglas que si hubiera entrado por el navegador, y el
 * catálogo que se publica queda atado a su identidad. No se usa nunca la clave
 * de servicio: un agente en el equipo de alguien no debe tenerla.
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
  const contrasena = process.env.ACTA_PRO_PASSWORD;
  exigir(
    url && clave && correo && contrasena,
    "Defina ACTA_PRO_ACCESS_TOKEN, o bien NEXT_PUBLIC_SUPABASE_URL, " +
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, ACTA_PRO_EMAIL y ACTA_PRO_PASSWORD.",
  );

  const auth = createClient(url, clave, { auth: { persistSession: false } });
  const { data, error } = await auth.auth.signInWithPassword({ email: correo, password: contrasena });
  exigir(!error && data.session, "No se pudo iniciar sesión en ACTA PRO con esas credenciales.");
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

async function main() {
  const sincroniza = argumento("sincronizar");
  const importa = argumento("importar");
  exigir(sincroniza || importa, "Use --sincronizar, --importar, o las dos.");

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

  console.log("\n  listo\n");
}

main().catch(() => {
  console.error("No se completó la sincronización. Revise sesión y conexión.");
  process.exit(1);
});
