import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  autorizarDispositivo,
  estadoDeVinculacion,
  PREFIJO_SIN_DOCUMENTAR,
  PREFIJOS_DOCUMENTADOS,
} from "@/lib/capture/devices";
import { proveedoresDisponibles } from "@/lib/capture/flow";
import { resetEnvCache } from "@/lib/env";

/**
 * La puerta que decide si un dispositivo se puede vincular.
 *
 * **Todo lo de aquí es simulado**: no hay dispositivo, no hay SDK y no hay
 * credenciales. Lo que se comprueba es que la puerta diga «no» cuando
 * corresponde y que explique cuál de los bloqueos es, porque de eso depende que
 * la pantalla pueda decir la verdad.
 *
 * Nada de esto demuestra que un PLAUD funcione. Eso solo lo demuestra un PLAUD.
 */

// `getEnv()` guarda el entorno en memoria la primera vez que se lee, asi que
// `vi.stubEnv` por si solo no tendria efecto: habria que vaciar la cache o
// estas pruebas pasarian leyendo el entorno de otra.
beforeEach(() => {
  resetEnvCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("autorización de dispositivo", () => {
  it("rechaza el prefijo 880 por no estar documentado, no por ser incompatible", () => {
    const resultado = autorizarDispositivo(PREFIJO_SIN_DOCUMENTAR);

    expect(resultado.autorizado).toBe(false);
    if (resultado.autorizado) return;
    expect(resultado.motivo).toBe("prefijo-sin-documentar");
    // La diferencia importa: «sin documentar» se resuelve preguntando,
    // «incompatible» no se resuelve.
    expect(resultado.detalle).toMatch(/no aparece en la tabla/);
    expect(resultado.detalle).toMatch(/PLAUD Developer/);
  });

  it("antepone el modelo a las credenciales", () => {
    // Con credenciales puestas, el 880 sigue rechazándose por el modelo.
    // Conseguir acceso de socio no convierte en compatible un aparato que no lo
    // sea, así que ese bloqueo tiene que ir primero o la pantalla diría que
    // solo faltan las claves.
    vi.stubEnv("PLAUD_CLIENT_ID", "id-de-prueba");
    vi.stubEnv("PLAUD_CLIENT_API_KEY", "clave-de-prueba");

    const resultado = autorizarDispositivo(PREFIJO_SIN_DOCUMENTAR);
    expect(resultado.autorizado).toBe(false);
    if (!resultado.autorizado) expect(resultado.motivo).toBe("prefijo-sin-documentar");
  });

  it("rechaza un modelo documentado cuando faltan las credenciales", () => {
    const documentado = Object.keys(PREFIJOS_DOCUMENTADOS)[0];
    const resultado = autorizarDispositivo(documentado);

    expect(resultado.autorizado).toBe(false);
    if (!resultado.autorizado) expect(resultado.motivo).toBe("sin-credenciales");
  });

  it("acepta un modelo documentado cuando hay credenciales", () => {
    vi.stubEnv("PLAUD_CLIENT_ID", "id-de-prueba");
    vi.stubEnv("PLAUD_CLIENT_API_KEY", "clave-de-prueba");

    const resultado = autorizarDispositivo("881");
    expect(resultado.autorizado).toBe(true);
    if (resultado.autorizado) expect(resultado.modelo).toBe("Plaud NotePro");
  });

  it("no acepta el número de serie completo, solo el prefijo", () => {
    // Si se colara el número entero, quedaría guardado un identificador de
    // aparato que no hace falta para nada.
    const resultado = autorizarDispositivo("8812345678");
    expect(resultado.autorizado).toBe(false);
    if (!resultado.autorizado) expect(resultado.motivo).toBe("prefijo-invalido");
  });

  it("rechaza un prefijo que no corresponde a ningún modelo", () => {
    const resultado = autorizarDispositivo("123");
    expect(resultado.autorizado).toBe(false);
    if (!resultado.autorizado) expect(resultado.motivo).toBe("prefijo-desconocido");
  });
});

describe("estado de vinculación que ve la pantalla", () => {
  it("nunca dice que se puede vincular, ni con credenciales", () => {
    vi.stubEnv("PLAUD_CLIENT_ID", "id-de-prueba");
    vi.stubEnv("PLAUD_CLIENT_API_KEY", "clave-de-prueba");

    const estado = estadoDeVinculacion();
    // Falta ACTA PRO Connect, que es quien habla por Bluetooth. El servidor no
    // ve el dispositivo por sí mismo, así que no puede prometerlo.
    expect(estado.puedeVincular).toBe(false);
    expect(estado.credenciales).toBe(true);
    expect(estado.detalle).toMatch(/ACTA PRO Connect/);
  });

  it("enumera los tres bloqueos cuando no hay credenciales", () => {
    const estado = estadoDeVinculacion();
    expect(estado.credenciales).toBe(false);
    expect(estado.detalle).toMatch(/credenciales/);
    expect(estado.detalle).toMatch(/ACTA PRO Connect/);
    expect(estado.detalle).toMatch(/compatible/);
  });
});

describe("proveedores de transcripción ofrecidos", () => {
  it("PLAUD no está disponible y dice qué falta", () => {
    const plaud = proveedoresDisponibles().find((p) => p.proveedor === "plaud")!;
    expect(plaud.disponible).toBe(false);
    expect(plaud.motivo).toMatch(/credenciales/);
  });

  it("el proveedor simulado se ofrece solo con DEMO_MODE", () => {
    // La configuración de las pruebas deja DEMO_MODE activo.
    expect(proveedoresDisponibles().find((p) => p.proveedor === "simulado")!.disponible).toBe(true);

    vi.stubEnv("DEMO_MODE", "false");
    resetEnvCache();
    expect(proveedoresDisponibles().find((p) => p.proveedor === "simulado")!.disponible).toBe(false);
  });
});
