import { credencialAusente, SIN_CREDENCIAL, validatePreview } from "@/lib/preview-isolation.mjs";
import { proveedorActivo } from "@/lib/anthropic/provider";
import { ejecutorLocalHabilitado } from "@/lib/anthropic/jobs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  REQUIRED_IN_PRODUCTION,
  getEnv,
  isDemoMode,
  missingRequiredVariables,
  resetEnvCache,
} from "@/lib/env";

const TOUCHED = [
  ...REQUIRED_IN_PRODUCTION,
  "DEMO_MODE",
  "ACTA_PREVIEW_SUPABASE_REF",
  "ACTA_MINUTES_PROVIDER",
  "ACTA_PLAUD_CATALOGUE",
  // Las demás claves de integración que el guardarraíl vigila. Sin ellas,
  // una prueba unitaria depende del entorno de despliegue, y entonces no
  // prueba el código: prueba la máquina.
  "RESEND_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "RUNACHAY_API_KEY",
  "ACTA_PLAUD_BRIDGE_KEY",
  "CONTEXT",
  "NETLIFY",
  "DEEPGRAM_DIARIZE_MODEL",
  "ANTHROPIC_MODEL",
  "ANTHROPIC_TIMEOUT_MS",
];

function clear() {
  for (const name of TOUCHED) delete process.env[name];
  resetEnvCache();
}

beforeEach(clear);
afterEach(clear);

describe("missingRequiredVariables", () => {
  it("no reclama nada en modo demostración, aunque falte todo", () => {
    process.env.DEMO_MODE = "true";
    resetEnvCache();

    expect(missingRequiredVariables()).toEqual([]);
  });

  it("nombra cada variable indispensable que falte con DEMO_MODE=false", () => {
    process.env.DEMO_MODE = "false";
    resetEnvCache();

    expect(missingRequiredVariables()).toEqual([...REQUIRED_IN_PRODUCTION]);
  });

  it("deja de reclamar las que ya están puestas", () => {
    process.env.DEMO_MODE = "false";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proyecto.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "clave";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "servicio";
    process.env.DEEPGRAM_API_KEY = "deepgram";
    resetEnvCache();

    // Es justo el caso del despliegue: solo falta la clave de Anthropic.
    expect(missingRequiredVariables()).toEqual(["ANTHROPIC_API_KEY"]);
  });

  it("permite Auth y Storage en un Preview aislado sin claves de IA", () => {
    const ref = "abcdefghijklmnopqrst";
    process.env.ACTA_PREVIEW_SUPABASE_REF = ref;
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${ref}.supabase.co`;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fixture-public";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service";
    process.env.ACTA_MINUTES_PROVIDER = "simulado";
    process.env.DEMO_MODE = "false";
    expect(missingRequiredVariables()).toEqual([]);
    expect(proveedorActivo()).toBe("simulado");
    expect(ejecutorLocalHabilitado()).toBe(false);
    process.env.DEEPGRAM_API_KEY = "fixture-paid";
    expect(() => getEnv()).toThrow(/credenciales/);
    delete process.env.DEEPGRAM_API_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://lmscltbyehofrwtddbfn.supabase.co";
    expect(() => getEnv()).toThrow(/exclusivo/);
  });

  it("un Preview válido no se rompe por variables del entorno de despliegue", () => {
    // Esto es lo que tumbó la construcción de producción: el catálogo de
    // PLAUD venía en `true` desde el entorno y hacía fallar una prueba que
    // montaba un Preview correcto.
    const ref = "abcdefghijklmnopqrst";
    process.env.ACTA_PREVIEW_SUPABASE_REF = ref;
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://${ref}.supabase.co`;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fixture-public";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service";
    process.env.ACTA_MINUTES_PROVIDER = "simulado";
    process.env.DEMO_MODE = "false";
    resetEnvCache();
    expect(() => getEnv()).not.toThrow();

    // Con el catálogo activo sí debe quejarse: entonces el Preview tocaría
    // la cuenta de PLAUD de una persona real.
    process.env.ACTA_PLAUD_CATALOGUE = "true";
    resetEnvCache();
    expect(() => getEnv()).toThrow(/aisladas/);
  });

  it("trata una variable en blanco como ausente", () => {
    process.env.DEMO_MODE = "false";
    process.env.ANTHROPIC_API_KEY = "   ";
    resetEnvCache();

    expect(missingRequiredVariables()).toContain("ANTHROPIC_API_KEY");
  });
});

describe("DEMO_MODE", () => {
  it("se activa por defecto para que la aplicación arranque sin claves", () => {
    expect(isDemoMode()).toBe(true);
  });

  it.each([
    ["false", false],
    ["0", false],
    ["no", false],
    ["true", true],
    ["1", true],
    ["sí", true],
  ])("interpreta %s como %s", (raw, expected) => {
    process.env.DEMO_MODE = raw;
    resetEnvCache();

    expect(isDemoMode()).toBe(expected);
  });
});

describe("valores por defecto", () => {
  it("fija nova-3, es-419 y diarize_model=latest sin configuración", () => {
    const env = getEnv();

    expect(env.NEXT_PUBLIC_DEEPGRAM_MODEL).toBe("nova-3");
    expect(env.NEXT_PUBLIC_DEEPGRAM_LANGUAGE).toBe("es-419");
    expect(env.DEEPGRAM_DIARIZE_MODEL).toBe("latest");
    expect(env.ANTHROPIC_MODEL).toBe("claude-sonnet-5");
  });

  it("el plazo de Anthropic cabe dentro del limite real de 30 s de la funcion", () => {
    const env = getEnv();

    // No es una preferencia estética: si el plazo del SDK excede el de la
    // plataforma, la función muere antes de que el SDK se rinda y quien usa la
    // aplicación recibe un error de pasarela en vez de un mensaje legible.
    expect(env.ANTHROPIC_TIMEOUT_MS).toBe(24_000);
    expect(env.ANTHROPIC_TIMEOUT_MS).toBeLessThan(30_000);
  });

  it("se puede ampliar el plazo donde la plataforma lo permita", () => {
    process.env.ANTHROPIC_TIMEOUT_MS = "120000";
    resetEnvCache();

    expect(getEnv().ANTHROPIC_TIMEOUT_MS).toBe(120_000);
  });
});

describe("centinela de credenciales del Deploy Preview", () => {
  /*
    Lo que estas pruebas protegen, y por qué existe el centinela.

    En un sitio de Netlify con un solo conjunto de variables, **quitar una
    clave del contexto `deploy-preview` no basta**: Netlify sigue entregando
    el valor de producción en ejecución para lo que el contexto no define. Se
    comprobó con la previsualización publicada, que recibía
    `ANTHROPIC_API_KEY` de producción sin tener valor propio. Y Netlify ignora
    una cadena vacía, así que tampoco se puede anular así.

    De ahí el centinela: la clave se declara ausente con un valor explícito.
  */
  const BASE = {
    CONTEXT: "deploy-preview",
    ACTA_PREVIEW_SUPABASE_REF: "abcdefghijklmnopqrst",
    NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publicable",
    SUPABASE_SERVICE_ROLE_KEY: "servicio",
    ACTA_MINUTES_PROVIDER: "simulado",
    DEMO_MODE: "false",
    ACTA_PLAUD_CATALOGUE: "false",
  };

  it("acepta una clave declarada ausente con el centinela", () => {
    expect(() =>
      validatePreview({ ...BASE, ANTHROPIC_API_KEY: SIN_CREDENCIAL, DEEPGRAM_API_KEY: SIN_CREDENCIAL }),
    ).not.toThrow();
  });

  it("rechaza una credencial real y la nombra", () => {
    // Nombrarla importa: en un entorno que no se puede inspeccionar desde
    // fuera, un aviso genérico obliga a adivinar sobre una lista de seis.
    expect(() => validatePreview({ ...BASE, ANTHROPIC_API_KEY: "sk-real-de-produccion" }))
      .toThrowError(/ANTHROPIC_API_KEY/);
  });

  it("nombra todas las que sobran, no solo la primera", () => {
    try {
      validatePreview({ ...BASE, ANTHROPIC_API_KEY: "sk-a", DEEPGRAM_API_KEY: "dg-b" });
      throw new Error("debería haber lanzado");
    } catch (fallo) {
      const mensaje = (fallo as Error).message;
      expect(mensaje).toContain("ANTHROPIC_API_KEY");
      expect(mensaje).toContain("DEEPGRAM_API_KEY");
    }
  });

  it("el centinela no cuenta como credencial configurada", () => {
    // Si contara, la pantalla ofrecería transcripción o correo que fallarían
    // con un error de autenticación, y eso se confunde con un defecto del
    // producto.
    expect(credencialAusente(SIN_CREDENCIAL)).toBe(true);
    expect(credencialAusente("")).toBe(true);
    expect(credencialAusente("   ")).toBe(true);
    expect(credencialAusente(undefined)).toBe(true);
    expect(credencialAusente("sk-de-verdad")).toBe(false);
  });

  it("no interviene fuera de una previsualización", () => {
    expect(() => validatePreview({ CONTEXT: "production", ANTHROPIC_API_KEY: "sk-real" })).not.toThrow();
  });
});
