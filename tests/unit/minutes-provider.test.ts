import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  generadorRegistrado,
  generarBorrador,
  proveedorActivo,
  proveedorConfigurado,
} from "@/lib/anthropic/provider";
import { generateMinutesSimulated, MODELO_SIMULADO } from "@/lib/anthropic/simulated";
import { MinutesSchema, findOrphanSourceIds } from "@/lib/schemas/minutes";
import { baseDeDatosLocal, entornoSinDatosReales } from "@/lib/testing/guards";
import { resetEnvCache } from "@/lib/env";
import type { MeetingDetail, TranscriptSegment } from "@/lib/types";

/**
 * El proveedor simulado de actas y las guardas que lo encierran.
 *
 * Dos cosas se comprueban aquí, y la segunda importa más que la primera:
 *
 * 1. Que el simulado produzca un borrador que pase **el mismo** endurecimiento
 *    que la salida del modelo. Si pasara por un camino más permisivo, el
 *    recorrido de pruebas no verificaría el que corre en producción.
 * 2. Que **no se pueda activar donde haya datos reales**, ni por descuido ni
 *    degradándose en silencio.
 */

function segmento(id: string, hablante: string, texto: string, inicio: number): TranscriptSegment {
  return {
    id,
    meeting_id: "33333333-3333-4333-8333-333333333333",
    speaker_label: hablante,
    start_seconds: inicio,
    end_seconds: inicio + 20,
    text: texto,
    confidence: 0.9,
    is_final: true,
    created_at: "2026-11-28T00:00:00.000Z",
  };
}

const SEGMENTOS = [
  segmento("s1", "Hablante 1", "Buenas tardes, gracias por venir a la reunión.", 0),
  segmento("s2", "Hablante 2", "Gracias a usted por el tiempo.", 20),
  segmento("s3", "Hablante 1", "En matemáticas ha mejorado de forma sostenida este quimestre.", 40),
  segmento("s4", "Hablante 2", "Me comprometo a revisar la agenda escolar todos los días.", 60),
  segmento("s5", "Hablante 1", "Acordamos que enviaré un reporte quincenal al correo institucional.", 80),
];

const DETALLE = {
  meeting: { id: "33333333-3333-4333-8333-333333333333", title: "Seguimiento del segundo quimestre" },
  participants: [],
} as unknown as MeetingDetail;

beforeEach(() => {
  resetEnvCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("proveedor simulado de actas", () => {
  it("produce un borrador que cumple el esquema y no cita segmentos inexistentes", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {});

    // Las mismas dos comprobaciones que se aplican a la salida del modelo.
    expect(MinutesSchema.safeParse(resultado.minutes).success).toBe(true);
    expect(findOrphanSourceIds(resultado.minutes, new Set(SEGMENTOS.map((s) => s.id)))).toEqual([]);
  });

  it("se identifica como simulado en el modelo y en las advertencias", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {});

    expect(resultado.model).toBe(MODELO_SIMULADO);
    // Que lo diga el acta misma, no solo la respuesta: quien abra el borrador
    // tiene que verlo sin consultar la base.
    expect(resultado.minutes.review_warnings[0]).toMatch(/SIMULADO/);
    expect(resultado.minutes.review_warnings[0]).toMatch(/ning[úu]n modelo de lenguaje/i);
  });

  it("no consume ningún token, y lo declara", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {});
    expect(resultado.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
  });

  it("no finge análisis: no marca lenguaje subjetivo", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {});

    // Detectar lenguaje subjetivo exige interpretar. Devolver marcas aquí seria
    // presentar como análisis algo que nadie analizó.
    expect(resultado.minutes.language_flags).toEqual([]);
    expect(resultado.minutes.pending_items.join(" ")).toMatch(/no redacta/);
  });

  it("cita las intervenciones textualmente y las atribuye a quien las dijo", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {
      "Hablante 1": "Docente Ficticia",
    });

    const hecho = resultado.minutes.facts.find((f) => f.source_segment_ids.includes("s3"));
    expect(hecho?.statement).toContain("ha mejorado de forma sostenida");
    // El nombre asignado, cuando lo hay; la etiqueta cruda cuando no.
    expect(hecho?.attributed_to).toBe("Docente Ficticia");
    expect(
      resultado.minutes.facts.find((f) => f.source_segment_ids.includes("s2"))?.attributed_to,
    ).toBe("Hablante 2");
  });

  it("separa acuerdos de compromisos sin contar dos veces el mismo segmento", async () => {
    const resultado = await generateMinutesSimulated(DETALLE, SEGMENTOS, {});

    const acuerdos = resultado.minutes.agreements.flatMap((a) => a.source_segment_ids);
    const compromisos = resultado.minutes.commitments.flatMap((c) => c.source_segment_ids);

    expect(compromisos).toContain("s4"); // «me comprometo»
    expect(acuerdos).toContain("s5"); // «acordamos»
    expect(acuerdos).not.toContain("s4");
  });

  it("se niega cuando no hay transcripción, igual que el proveedor real", async () => {
    await expect(generateMinutesSimulated(DETALLE, [], {})).rejects.toThrow(/No hay transcripción/);
  });
});

describe("selección de proveedor", () => {
  it("por omisión es Anthropic, no el simulado", () => {
    expect(proveedorConfigurado()).toBe("anthropic");
  });

  it("un valor desconocido cae en Anthropic, no en el simulado", () => {
    vi.stubEnv("ACTA_MINUTES_PROVIDER", "cualquier-cosa");
    resetEnvCache();

    // Caer en el simulado ante un valor que no se entiende produciría actas
    // inventadas sin que nadie lo pidiera.
    expect(proveedorConfigurado()).toBe("anthropic");
  });

  it("el simulado se registra como «demo», nunca como «anthropic»", () => {
    expect(generadorRegistrado("simulado")).toBe("demo");
    expect(generadorRegistrado("anthropic")).toBe("anthropic");
  });
});

describe("guardas del entorno", () => {
  it("reconoce como local una base de esta máquina", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    resetEnvCache();
    expect(baseDeDatosLocal()).toBe(true);
  });

  it("no da por local una base remota", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co");
    vi.stubEnv("DEMO_MODE", "false");
    resetEnvCache();

    expect(baseDeDatosLocal()).toBe(false);
    expect(entornoSinDatosReales()).toBe(false);
  });

  it("una URL ilegible no se interpreta como local", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "esto-no-es-una-url");
    vi.stubEnv("DEMO_MODE", "false");
    resetEnvCache();

    // Ante la duda se cierra. Lo contrario convertiría una errata en un agujero.
    expect(baseDeDatosLocal()).toBe(false);
  });

  it("pedir el simulado contra una base remota lanza, no se degrada", async () => {
    vi.stubEnv("ACTA_MINUTES_PROVIDER", "simulado");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abcdefgh.supabase.co");
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ANTHROPIC_API_KEY", "clave-de-prueba");
    resetEnvCache();

    // Degradarse al proveedor real sería lo cómodo y lo peligroso: una prueba
    // que cree estar simulando y esté gastando crédito contra datos de verdad.
    expect(() => proveedorActivo()).toThrow(/no está disponible/);
    await expect(generarBorrador(DETALLE, SEGMENTOS, {})).rejects.toThrow(/no está disponible/);
  });

  it("el simulado sí se permite contra una base local", async () => {
    vi.stubEnv("ACTA_MINUTES_PROVIDER", "simulado");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("DEMO_MODE", "false");
    resetEnvCache();

    expect(proveedorActivo()).toBe("simulado");
    const resultado = await generarBorrador(DETALLE, SEGMENTOS, {});
    expect(resultado.proveedor).toBe("simulado");
    expect(resultado.model).toBe(MODELO_SIMULADO);
  });

  it("sin Anthropic configurado y sin simulado pedido, se dice que falta Anthropic", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    resetEnvCache();
    expect(() => proveedorActivo()).toThrow(/Anthropic no está configurado/);
  });
});
