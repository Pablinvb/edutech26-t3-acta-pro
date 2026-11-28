#!/usr/bin/env node
import { spawn } from "node:child_process";

/**
 * Portero de las pruebas que cuestan dinero.
 *
 * Envuelve a los niveles de prueba que llaman a proveedores externos de verdad
 * —Anthropic, Deepgram y, cuando haya credenciales, PLAUD— y se niega a
 * ejecutarlos salvo autorización expresa:
 *
 *   ACTA_ALLOW_PAID_TESTS=1 npm run test:smoke
 *
 * ## Por qué un portero y no solo documentación
 *
 * Porque antes había una prueba que gastaba un crédito de Anthropic cada vez
 * que se ejecutaba y nada lo advertía: se llamaba `test:e2e:local` y parecía
 * una prueba local como cualquier otra. El problema de eso no es el importe, es
 * que una prueba que cuesta se ejecuta poco, y una prueba que se ejecuta poco
 * deja de avisar de nada.
 *
 * Las pruebas smoke siguen omitiendo cada bloque cuyo proveedor no esté
 * configurado, y eso se deja como está: sin credencial no hay nada que
 * comprobar. Lo que cambia es que ya no se pueden lanzar sin querer.
 *
 * Nada de lo que hay aquí imprime una credencial.
 */

const AUTORIZACION = "ACTA_ALLOW_PAID_TESTS";

if (process.env[AUTORIZACION] !== "1") {
  console.error(
    [
      "",
      "  Estas pruebas llaman a proveedores externos de verdad y consumen crédito.",
      "",
      `  Para ejecutarlas, autorícelo de forma expresa con ${AUTORIZACION}=1:`,
      "",
      `      ${AUTORIZACION}=1 npm run test:paid`,
      "",
      "  En PowerShell:",
      "",
      `      $env:${AUTORIZACION}="1"; npm run test:paid`,
      "",
      "  Las pruebas que no cuestan nada están en `npm run test:free`:",
      "  unitarias, de integración y los dos recorridos con proveedores simulados.",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

const [orden, ...argumentos] = process.argv.slice(2);
if (!orden) {
  console.error("Falta la orden que se quería ejecutar.");
  process.exit(1);
}

// `shell: true` en Windows porque la orden es casi siempre un `.cmd` de
// node_modules/.bin, que no se puede lanzar sin intérprete.
const hijo = spawn(orden, argumentos, { stdio: "inherit", shell: true });
hijo.on("exit", (codigo, senal) => process.exit(senal ? 1 : (codigo ?? 1)));
