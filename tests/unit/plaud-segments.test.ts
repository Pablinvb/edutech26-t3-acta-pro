import { afterEach, describe, expect, it, vi } from "vitest";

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
