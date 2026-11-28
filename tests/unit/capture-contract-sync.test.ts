import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * La documentación del contrato de captura y las rutas reales, cotejadas.
 *
 * ## Por qué existe esta prueba
 *
 * Porque conté mal. En el informe de la fase anterior escribí «once operaciones
 * HTTP» cuando son doce, y el documento del contrato tenía las doce bien. Nadie
 * lo habría notado, y ese es exactamente el problema: una documentación que se
 * desvía del código no avisa, simplemente deja de ser cierta, y quien la lea
 * después tomará decisiones con ella.
 *
 * Así que el recuento deja de ser una afirmación de prosa y pasa a ser una
 * comprobación. Si alguien añade un manejador y no lo documenta —o documenta
 * uno que no existe— esto falla aquí, no en una reunión seis semanas después.
 *
 * Es la misma idea que ya se aplica tres veces en este proyecto: la máquina de
 * estados escrita en TypeScript y en Postgres, el contrato repetido en Swift, y
 * ahora la tabla de operaciones frente a los archivos de ruta.
 */

const RAIZ = resolve(__dirname, "../..");
const DIRECTORIO_RUTAS = resolve(RAIZ, "src/app/api/capture");
const CONTRATO = resolve(RAIZ, "docs/CONTRATO_CAPTURA.md");

const METODOS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

/** Cada operación HTTP que existe de verdad, como `MÉTODO /ruta`. */
function operacionesReales(): string[] {
  const encontradas: string[] = [];

  const recorrer = (directorio: string) => {
    for (const entrada of readdirSync(directorio)) {
      const ruta = join(directorio, entrada);
      if (statSync(ruta).isDirectory()) {
        recorrer(ruta);
        continue;
      }
      if (entrada !== "route.ts") continue;

      const fuente = readFileSync(ruta, "utf8");
      // La ruta HTTP se deriva de la posición del archivo, que es como la
      // deriva Next: así no hay una segunda fuente de verdad que mantener.
      const url =
        "/api/capture/" +
        relative(DIRECTORIO_RUTAS, directorio).split(/[\\/]/).filter(Boolean).join("/");

      for (const metodo of METODOS) {
        if (new RegExp(`^export async function ${metodo}\\b`, "m").test(fuente)) {
          encontradas.push(`${metodo} ${url.replace(/\/$/, "")}`);
        }
      }
    }
  };

  recorrer(DIRECTORIO_RUTAS);
  return encontradas.sort();
}

/**
 * Cada operación que la tabla del contrato declara.
 *
 * Se leen solo las filas que empiezan por un método entre acentos graves, que
 * es el formato de esa tabla. Una consulta se escribe con `?`, que no forma
 * parte de la ruta en el sistema de archivos y se recorta.
 */
function operacionesDocumentadas(): string[] {
  const texto = readFileSync(CONTRATO, "utf8");
  const filas = [...texto.matchAll(/^\| `(GET|POST|PATCH|PUT|DELETE) ([^`?]+)\??[^`]*` \|/gm)];

  return filas
    .map(([, metodo, ruta]) => `${metodo} ${ruta.trim().replace(/\{id\}/g, "[id]").replace(/\/$/, "")}`)
    .sort();
}

describe("el contrato documentado y las rutas reales", () => {
  it("los archivos que hay que cotejar existen", () => {
    // Sin esto, la prueba pasaría por no encontrar nada que comparar, que es la
    // forma más silenciosa de no comprobar nada.
    expect(existsSync(DIRECTORIO_RUTAS), `falta ${DIRECTORIO_RUTAS}`).toBe(true);
    expect(existsSync(CONTRATO), `falta ${CONTRATO}`).toBe(true);
  });

  it("la tabla del contrato enumera exactamente las operaciones que existen", () => {
    const reales = operacionesReales();
    const documentadas = operacionesDocumentadas();

    expect(reales.length).toBeGreaterThan(0);
    expect(documentadas).toEqual(reales);
  });

  it("son trece, y el número no se afirma a mano en ningún sitio sin comprobarlo", () => {
    // El recuento concreto, por si alguien vuelve a escribirlo en prosa: son
    // trece manejadores sobre nueve archivos de ruta. Eran doce antes de que el
    // latido existiera, y en el informe de una fase anterior escribí "once",
    // que estaba mal. De ahí esta prueba.
    expect(operacionesReales()).toHaveLength(13);
  });

  it("cada manejador comprueba el acceso antes de actuar", () => {
    // No basta con que la ruta exista: si una se olvidara de cargar la sesión,
    // sería alcanzable sin institución. Se exige que cada archivo nombre la
    // comprobación, que es lo que se puede verificar leyendo el texto.
    const sinComprobacion: string[] = [];

    const recorrer = (directorio: string) => {
      for (const entrada of readdirSync(directorio)) {
        const ruta = join(directorio, entrada);
        if (statSync(ruta).isDirectory()) {
          recorrer(ruta);
          continue;
        }
        if (entrada !== "route.ts") continue;
        const fuente = readFileSync(ruta, "utf8");

        // Hay dos formas válidas de acotar, y la segunda no es un atajo:
        //
        // - La mayoría opera sobre **una** sesión, y la cargan con
        //   `cargarSesion`, que comprueba la institución y delega en
        //   `requireMeetingAccess`.
        // - El barrido opera sobre **todas** las de la institución, así que no
        //   hay una sesión que cargar. Lo que lo acota es exigir rol de
        //   administración y pasar `session.institution.id` a la consulta.
        const porSesion = /cargarSesion(DeDocente)?\(/.test(fuente) || /requireMeetingAccess/.test(fuente);
        const porInstitucion =
          /session\.profile\.role !== "admin"/.test(fuente) && /session\.institution\.id/.test(fuente);

        if (!/requireApiSession/.test(fuente) || !(porSesion || porInstitucion)) {
          sinComprobacion.push(relative(RAIZ, ruta));
        }
      }
    };

    recorrer(DIRECTORIO_RUTAS);
    expect(sinComprobacion).toEqual([]);
  });
});
