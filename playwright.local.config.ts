import { defineConfig, devices } from "@playwright/test";

import { clavesExternas, pilaLocal } from "./tests/e2e-local/fixture";

/**
 * Recorrido funcional completo contra la pila **local** de Supabase.
 *
 * El otro recorrido (`playwright.config.ts`) corre en modo demostración, con
 * un repositorio en memoria: prueba la interfaz, no la integración. Este corre
 * contra Postgres y el bucket de verdad, que es donde aparecen los fallos que
 * la demostración no puede ver: una consulta que el esquema ya no admite, un
 * permiso retirado, una función que tarda más de lo que dura.
 *
 * ## Dos modos, y por omisión el que no cuesta dinero
 *
 *   npm run test:e2e:local        proveedor simulado, gratis
 *   npm run test:e2e:local:real   Anthropic de verdad, consume credito
 *
 * El segundo exige `ACTA_ALLOW_PAID_TESTS=1`, y la diferencia entre los dos es
 * una variable de entorno: el **mismo** recorrido, el **mismo** manejador en
 * segundo plano y el **mismo** endurecimiento del esquema. Lo único que cambia
 * es quién redacta el borrador.
 *
 * Que el modo gratuito sea el de omisión no es comodidad: una prueba que
 * cuesta dinero cada vez que se ejecuta se acaba ejecutando poco, y una prueba
 * que se ejecuta poco deja de ser una red.
 *
 * Ninguna clave se imprime.
 */
const PAGADO = process.env.ACTA_ALLOW_PAID_TESTS === "1";
const PORT = Number(process.env.E2E_LOCAL_PORT ?? 3102);
const baseURL = `http://localhost:${PORT}`;

const pila = pilaLocal();
const claves = PAGADO ? clavesExternas() : {ANTHROPIC_API_KEY:"offline-test", DEEPGRAM_API_KEY:"offline-test", ANTHROPIC_MODEL:"simulado-v1"};

if (!PAGADO && process.env.ACTA_MINUTES_PROVIDER === "anthropic") {
  // Pedir el proveedor real sin autorizar el gasto es casi siempre un
  // descuido. Se para antes de construir, no a mitad del recorrido.
  throw new Error(
    "Se pidio ACTA_MINUTES_PROVIDER=anthropic sin ACTA_ALLOW_PAID_TESTS=1. " +
      "El recorrido con proveedor real consume credito: use npm run test:e2e:local:real.",
  );
}

export default defineConfig({
  testDir: "./tests/e2e-local",
  globalSetup: "./tests/e2e-local/global-setup.ts",
  globalTeardown: "./tests/e2e-local/global-teardown.ts",
  // La generación real del borrador es el paso lento del recorrido: se le deja
  // margen sobre el plazo del propio modelo.
  timeout: 240_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL, trace: "retain-on-failure", permissions: [] },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    // La construcción de producción más el arranque no caben siempre en los
    // 300 s por defecto de la otra configuración.
    timeout: 600_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      // Sin modo demostración: se quiere la integración, no la simulación.
      DEMO_MODE: "false",
      NEXT_PUBLIC_SUPABASE_URL: pila.apiUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pila.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: pila.serviceKey,
      // Claves reales de los servicios externos. Deepgram no llega a usarse
      // -el recorrido no graba audio- pero sin ella la aplicación se considera
      // mal configurada y redirige a la página de integraciones.
      //
      // La de Anthropic se pasa siempre porque la aplicación comprueba que
      // exista; en el modo gratuito **no se llama** al servicio, porque el
      // proveedor activo es el simulado.
      ANTHROPIC_API_KEY: claves.ANTHROPIC_API_KEY ?? "",
      ANTHROPIC_MODEL: claves.ANTHROPIC_MODEL ?? "claude-sonnet-5",
      DEEPGRAM_API_KEY: claves.DEEPGRAM_API_KEY ?? "",
      NEXT_PUBLIC_APP_URL: baseURL,

      // Quién redacta el borrador. Por omisión, nadie que cobre.
      ACTA_MINUTES_PROVIDER: PAGADO ? "anthropic" : "simulado",

      // El despacho del trabajo en segundo plano. `/.netlify/functions/*` solo
      // lo sirve Netlify, y aquí el servidor es `next start`: sin esto, el
      // despacho recibe 404, el trabajo se queda en cola y el recorrido falla
      // en la generación. El ejecutor local corre el **mismo** manejador.
      ACTA_LOCAL_JOB_RUNNER: "true",
    },
  },
});
