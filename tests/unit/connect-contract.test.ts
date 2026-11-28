import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { CAPTURE_STATES } from "@/lib/capture/state";

/**
 * El contrato entre ACTA PRO Connect y el servidor.
 *
 * ## Por qué esta prueba existe
 *
 * De ACTA PRO Connect no se puede verificar casi nada todavía: no hay SDK, no
 * hay credenciales y no hay entorno de compilación —este proyecto se desarrolla
 * en Windows y Xcode no existe aquí—. **Nada del Swift de `connect/` se ha
 * compilado.**
 *
 * Pero hay una parte que no depende de ninguna de esas tres cosas, y es
 * justamente la que más se rompe en la práctica: los nombres de los estados y
 * las rutas. Si el Swift y el servidor dejan de coincidir ahí, la aplicación
 * falla el primer día con el aparato delante, que es el peor momento posible
 * para enterarse.
 *
 * Así que eso sí se comprueba, y se comprueba leyendo los archivos de verdad en
 * lugar de una copia. Es la misma idea que ya se aplica entre TypeScript y el
 * disparador de Postgres: la definición está escrita dos veces a propósito, y
 * la forma de descubrir que han divergido es que algo falle.
 *
 * ## Lo que esta prueba NO demuestra
 *
 * No demuestra que la aplicación compile, ni que funcione, ni que el
 * dispositivo responda. Solo que las dos mitades hablan del mismo contrato.
 */

const RAIZ = resolve(__dirname, "../..");
const SWIFT_ESTADOS = resolve(RAIZ, "connect/ios/ActaProConnect/CaptureState.swift");
const SWIFT_CLIENTE = resolve(RAIZ, "connect/ios/ActaProConnect/ActaProClient.swift");

function leer(ruta: string): string {
  if (!existsSync(ruta)) {
    throw new Error(
      `No existe ${ruta}. Si el archivo se movió, esta prueba hay que actualizarla: ` +
        "no debe pasar por no encontrar lo que tiene que comprobar.",
    );
  }
  return readFileSync(ruta, "utf8");
}

describe("contrato de ACTA PRO Connect", () => {
  it("el Swift declara exactamente los mismos ocho estados que el servidor", () => {
    const fuente = leer(SWIFT_ESTADOS);

    // Solo los `case` de la enumeración, que son los que viajan por HTTP. Se
    // excluye el `switch` recortando en la primera llave de función.
    const hastaElPrimerSwitch = fuente.slice(0, fuente.indexOf("var siguientes"));
    const declarados = [...hastaElPrimerSwitch.matchAll(/^\s{4}case (\w+)$/gm)].map((m) => m[1]);

    expect(declarados).toEqual([...CAPTURE_STATES]);
  });

  it("cada ruta que declara el cliente Swift existe en el servidor", () => {
    const fuente = leer(SWIFT_CLIENTE);

    // Las rutas se declaran en un solo sitio del Swift, con interpolación para
    // el identificador. Se traduce `\(id)` al segmento dinámico de Next.
    const rutas = [...fuente.matchAll(/"(\/api\/capture\/[^"]*)"/g)].map((m) => m[1]);
    expect(rutas.length).toBeGreaterThanOrEqual(7);

    for (const ruta of rutas) {
      const segmentos = ruta.replace("\\(id)", "[id]").replace(/^\/api\//, "");
      const archivo = resolve(RAIZ, "src/app/api", segmentos, "route.ts");
      expect(existsSync(archivo), `falta la ruta del servidor para ${ruta} (${archivo})`).toBe(true);
    }
  });

  it("el cliente Swift manda solo el prefijo del número de serie, nunca el completo", () => {
    const fuente = leer(SWIFT_CLIENTE);

    // Esto no es estilo: el número completo identifica un aparato concreto y el
    // servidor no lo necesita para decidir si el modelo está soportado.
    expect(fuente).toContain("prefijoSerie");
    expect(fuente).not.toMatch(/serialNumber|numeroDeSerie\b/);
  });

  it("el cliente Swift no normaliza la transcripción por su cuenta", () => {
    const fuente = leer(SWIFT_CLIENTE);

    // La traducción de la respuesta de PLAUD a segmentos vive en un solo sitio,
    // en el servidor. Escribirla también en Swift sería tenerla dos veces y
    // descubrir que discrepan el día que PLAUD cambie un nombre de campo.
    expect(fuente).toContain("respuestaDePlaud");
    expect(fuente).not.toMatch(/speaker_label|start_seconds|end_seconds/);
  });
});
