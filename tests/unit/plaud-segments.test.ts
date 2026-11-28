import { afterEach, describe, expect, it, vi } from "vitest";

import { pedirAPlaud, recogerDePlaud } from "@/lib/capture/flow";
import { urlDePlaud } from "@/lib/plaud/client";
import { mapearTranscripcionPlaud } from "@/lib/plaud/segments";
import { capacidades, fuentePorDefecto, fuentesEnVivo } from "@/lib/transcription/sources";
import { resetEnvCache } from "@/lib/env";

/**
 * La traducción de PLAUD al contrato interno.
 *
 * **Las respuestas de estas pruebas son sintéticas.** PLAUD no publica un
 * ejemplo de su formato, de modo que lo que se comprueba aquí es el
 * comportamiento del traductor ante la forma que se supone, y —lo que más
 * importa— que **se niegue a adivinar** cuando la forma no encaja.
 *
 * Cuando llegue una respuesta auténtica, estas expectativas son lo primero que
 * hay que confrontar con ella.
 */
describe("traducción de la transcripción de PLAUD", () => {
  it("convierte segmentos en el contrato interno", () => {
    const resultado = mapearTranscripcionPlaud({
      status: "SUCCESS",
      segments: [
        { start: 0, end: 4.5, text: "  Buenas tardes, gracias por venir.  ", speaker: 0, confidence: 0.94 },
        { start: 4.5, end: 9, text: "Gracias a usted.", speaker: 1 },
      ],
    });

    expect(resultado.segments).toHaveLength(2);
    expect(resultado.segments[0].text).toBe("Buenas tardes, gracias por venir.");
    expect(resultado.segments[0].start).toBe(0);
    expect(resultado.segments[0].end).toBe(4.5);
    expect(resultado.segments[0].confidence).toBe(0.94);
    expect(resultado.segments[0].isFinal).toBe(true);
    // Sin confianza declarada se guarda `null`, no un número inventado.
    expect(resultado.segments[1].confidence).toBeNull();
    expect(resultado.duration).toBe(9);
    expect(resultado.text).toBe("Buenas tardes, gracias por venir. Gracias a usted.");
  });

  it("lee los resultados anidados que utiliza la plantilla de PLAUD", () => {
    const resultado = mapearTranscripcionPlaud({
      status: "SUCCESS", data: { results: [{ start: 0, end: 4, text: "Prueba", speaker_id: "Docente" }] },
    });
    expect(resultado.segments[0].speaker).toBe("Docente");
    expect(resultado.duration).toBe(4);
  });

  it("detecta marcas en milisegundos y las pasa a segundos", () => {
    const resultado = mapearTranscripcionPlaud({
      segments: [
        { start: 0, end: 1_800_000, text: "Media hora de reunión.", speaker: 0 },
      ],
    });

    // Sin esta conversión, media hora se guardaría como 500 horas.
    expect(resultado.segments[0].end).toBe(1800);
    expect(resultado.duration).toBe(1800);
  });

  it("conserva la etiqueta de hablante cuando viene como texto", () => {
    const resultado = mapearTranscripcionPlaud({
      segments: [{ start: 0, end: 2, text: "Hola.", speaker: "Docente" }],
    });

    expect(resultado.segments[0].speaker).toBe("Docente");
  });

  it("no inventa un hablante cuando no viene ninguno", () => {
    const resultado = mapearTranscripcionPlaud({
      segments: [{ start: 0, end: 2, text: "Hola." }],
    });

    expect(resultado.segments[0].speaker).toMatch(/sin identificar/i);
  });

  it("no deja que un segmento termine antes de empezar", () => {
    const resultado = mapearTranscripcionPlaud({
      segments: [{ start: 5, end: 3, text: "Marcas incoherentes.", speaker: 0 }],
    });

    expect(resultado.segments[0].end).toBeGreaterThanOrEqual(resultado.segments[0].start);
  });

  it("falla ruidosamente si la forma no es la esperada, y dice qué recibió", () => {
    // Es el caso que más importa: la forma real no está documentada. Producir
    // segmentos mal alineados en silencio sería peor que no producir ninguno.
    expect(() =>
      mapearTranscripcionPlaud({ status: "SUCCESS", transcript: "todo en un bloque" }),
    ).toThrow(/no tiene la forma esperada[\s\S]*status, transcript/);
  });

  it("rechaza una transcripción vacía", () => {
    expect(() => mapearTranscripcionPlaud({ segments: [] })).toThrow(/sin intervenciones/i);
  });
});

describe("fuentes de transcripción disponibles", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("PLAUD nunca se anuncia como fuente en vivo", () => {
    // La documentación de PLAUD describe la transcripción por lotes y no
    // documenta entrega en vivo. Anunciarla sería prometer lo que no hay.
    const plaud = capacidades().find((f) => f.nombre === "plaud")!;
    expect(plaud.enVivo).toBe(false);
    expect(plaud.pregrabado).toBe(true);
    expect(plaud.requiereAppNativa).toBe(true);
  });

  it("Deepgram sigue siendo la fuente por defecto cuando está configurada", () => {
    vi.stubEnv("DEEPGRAM_API_KEY", "clave-de-prueba");
    resetEnvCache();

    expect(fuentePorDefecto()).toBe("deepgram");
    expect(fuentesEnVivo()).toContain("deepgram");
  });

  it("sin credenciales de PLAUD, la fuente no está disponible", () => {
    vi.stubEnv("PLAUD_CLIENT_ID", "");
    vi.stubEnv("PLAUD_CLIENT_API_KEY", "");
    resetEnvCache();

    const plaud = capacidades().find((f) => f.nombre === "plaud")!;
    expect(plaud.configurada).toBe(false);
    expect(fuentesEnVivo()).not.toContain("plaud");
  });
});

describe("construcción de la URL de PLAUD", () => {
  /**
   * El fallo que esto fija costaría un diagnóstico entero mal interpretado.
   *
   * `new URL("/open/...", "https://host/developer/api")` devuelve
   * `https://host/open/...`: una ruta que empieza por barra es absoluta y
   * **descarta el camino de la base**. El cliente lo hacía así, de modo que
   * todas sus llamadas iban a una URL inexistente.
   *
   * No se notaba porque sin credenciales no se llamaba a nada. El día que
   * llegaran, cada petición habría devuelto 404 y lo primero que se habría
   * revisado serían las credenciales, que estarían perfectamente bien.
   *
   * Comprobado contra el host real el 2026-11-28: la URL mala responde 404 y
   * la buena, 401. Un 401 es lo correcto para una ruta que existe y a la que
   * no se está autorizado.
   */
  const BASE = "https://platform-us.plaud.ai/developer/api";

  it("conserva el camino de la base", () => {
    expect(urlDePlaud(BASE, "/open/partner/ai/transcriptions/").href).toBe(
      "https://platform-us.plaud.ai/developer/api/open/partner/ai/transcriptions/",
    );
  });

  it("da igual que la ruta lleve barra inicial o no", () => {
    expect(urlDePlaud(BASE, "open/partner/ai/transcriptions/").href).toBe(
      urlDePlaud(BASE, "/open/partner/ai/transcriptions/").href,
    );
    // Varias barras seguidas tampoco deben producir una ruta rara.
    expect(urlDePlaud(BASE, "///open/x").href).toBe(
      "https://platform-us.plaud.ai/developer/api/open/x",
    );
  });

  it("da igual que la base termine en barra o no", () => {
    expect(urlDePlaud(`${BASE}/`, "/open/x").href).toBe(urlDePlaud(BASE, "/open/x").href);
  });

  it("no se sale del host ni del camino de la base", () => {
    // Una ruta no debe poder redirigir la llamada a otro sitio.
    expect(urlDePlaud(BASE, "/open/x").hostname).toBe("platform-us.plaud.ai");
    expect(urlDePlaud(BASE, "/open/x").pathname.startsWith("/developer/api/")).toBe(true);
  });
})

describe("contrato del trabajo PLAUD con transporte simulado", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("reserva una referencia y consulta el mismo trabajo hasta obtener los segmentos", async () => {
    vi.stubEnv("PLAUD_CLIENT_ID", "ficticio");
    vi.stubEnv("PLAUD_CLIENT_API_KEY", "ficticia");
    resetEnvCache();
    const fetchSimulado = vi.fn()
      .mockResolvedValueOnce(Response.json({ transcription_id: "trabajo-1" }))
      .mockResolvedValueOnce(Response.json({ status: "PROGRESS" }))
      .mockResolvedValueOnce(Response.json({ status: "SUCCESS", data: { results: [
        { start: 0, end: 9, text: "Reunión ficticia.", speaker_id: "A" },
      ] } }));
    vi.stubGlobal("fetch", fetchSimulado);
    const id = await pedirAPlaud("https://example.invalid/audio");
    expect(id).toBe("trabajo-1");
    expect(await recogerDePlaud(id)).toBeNull();
    expect((await recogerDePlaud(id))?.duration).toBe(9);
    expect(fetchSimulado.mock.calls.map(([, init]) => init.method)).toEqual(["POST", "GET", "GET"]);
  });
});
