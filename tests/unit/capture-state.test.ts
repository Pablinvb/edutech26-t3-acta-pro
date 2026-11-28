import { describe, expect, it } from "vitest";

import {
  CAPTURE_STATES,
  esTerminal,
  exigirTransicion,
  puedeTransicionar,
  TransicionDeCapturaInvalida,
  type CaptureState,
} from "@/lib/capture/state";
import { CAPTURE_EVENTS, ESTADO_TRAS_EVENTO, validarEvento } from "@/lib/capture/events";
import { capturaDisponible } from "@/lib/transcription/sources";

/**
 * La máquina de estados de la captura y los contratos de sus eventos.
 *
 * Todo lo de aquí es **simulado**: no hay dispositivo, no hay SDK y no hay
 * credenciales. Lo que se comprueba es la lógica que gobernará la captura
 * cuando los haya, no que un PLAUD funcione.
 *
 * La misma matriz está escrita dos veces a propósito —aquí y en el disparador
 * de `capture_sessions`— porque la aplicación y la base tienen que coincidir, y
 * la forma de descubrir que no coinciden es que una de las dos falle.
 */

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  sesion_id: "22222222-2222-4222-8222-222222222222",
  meeting_id: "33333333-3333-4333-8333-333333333333",
  institution_id: "44444444-4444-4444-8444-444444444444",
  ocurrido_en: "2026-11-28T00:00:00.000Z",
};

describe("máquina de estados de la captura", () => {
  it("recorre el camino normal de principio a fin", () => {
    const camino: CaptureState[] = [
      "disconnected",
      "connecting",
      "connected",
      "recording",
      "transferring",
      "transcribing",
      "completed",
    ];

    for (let i = 0; i < camino.length - 1; i += 1) {
      expect(puedeTransicionar(camino[i], camino[i + 1])).toBe(true);
    }
  });

  it("no deja saltarse pasos", () => {
    // Saltar de conectado a transcribiendo significaría que hay audio que nadie
    // grabó ni transfirió.
    expect(puedeTransicionar("connected", "transcribing")).toBe(false);
    expect(puedeTransicionar("connected", "completed")).toBe(false);
    expect(puedeTransicionar("disconnected", "recording")).toBe(false);
    expect(puedeTransicionar("recording", "completed")).toBe(false);
  });

  it("no permite descartar audio volviendo atrás desde la grabación", () => {
    // Hubo una reunión y hay material: retroceder en silencio lo perdería.
    expect(puedeTransicionar("recording", "connected")).toBe(false);
    expect(puedeTransicionar("transferring", "recording")).toBe(false);
  });

  it("deja caer a failed desde cualquier punto vivo", () => {
    for (const estado of CAPTURE_STATES) {
      if (estado === "completed" || estado === "failed") continue;
      expect(puedeTransicionar(estado, "failed")).toBe(true);
    }
  });

  it("permite reintentar tras un fallo, pero desde el principio", () => {
    expect(puedeTransicionar("failed", "connecting")).toBe(true);
    // Reintentar la transferencia sin volver a conectar es lo que deja
    // sesiones colgadas para siempre.
    expect(puedeTransicionar("failed", "transferring")).toBe(false);
    expect(puedeTransicionar("failed", "transcribing")).toBe(false);
  });

  it("completed es terminal y failed no", () => {
    expect(esTerminal("completed")).toBe(true);
    expect(esTerminal("failed")).toBe(false);
  });

  it("exigirTransicion lanza con los dos estados en el mensaje", () => {
    expect(() => exigirTransicion("connected", "completed")).toThrow(TransicionDeCapturaInvalida);
    expect(() => exigirTransicion("connected", "completed")).toThrow(/connected -> completed/);
  });
});

describe("contratos de eventos", () => {
  it("cada evento declarado deja un estado conocido", () => {
    for (const evento of CAPTURE_EVENTS) {
      expect(CAPTURE_STATES).toContain(ESTADO_TRAS_EVENTO[evento]);
    }
  });

  it("valida un evento bien formado", () => {
    const evento = validarEvento({
      ...base,
      evento: "audio.transferred",
      estado: "transcribing",
      bytes: 1_048_576,
      sha256: "a".repeat(64),
    });

    expect(evento.evento).toBe("audio.transferred");
  });

  it("rechaza una huella que no es una huella", () => {
    expect(() =>
      validarEvento({
        ...base,
        evento: "audio.transferred",
        estado: "transcribing",
        bytes: 10,
        sha256: "no-es-un-sha256",
      }),
    ).toThrow();
  });

  it("rechaza un evento con un nombre que no existe", () => {
    expect(() =>
      validarEvento({ ...base, evento: "transcription.cancelada", estado: "failed" }),
    ).toThrow();
  });

  it("acota el motivo de un fallo para que no quepa una transcripción", () => {
    expect(() =>
      validarEvento({
        ...base,
        evento: "transcription.failed",
        estado: "failed",
        proveedor: "plaud",
        motivo: "x".repeat(201),
      }),
    ).toThrow();
  });
});

describe("fuentes de captura ofrecidas", () => {
  it("son exactamente tres", () => {
    expect(capturaDisponible().map((f) => f.fuente)).toEqual(["microfono", "plaud", "archivo"]);
  });

  it("PLAUD no se ofrece como disponible y explica por qué", () => {
    const plaud = capturaDisponible().find((f) => f.fuente === "plaud")!;

    // No basta con deshabilitarlo: quien lo vea tiene que saber qué falta.
    expect(plaud.disponible).toBe(false);
    expect(plaud.enVivo).toBe(false);
    expect(plaud.motivo).toMatch(/ACTA PRO Connect/);
    expect(plaud.motivo).toMatch(/compatible/);
  });

  it("subir un archivo nunca se anuncia como en vivo", () => {
    expect(capturaDisponible().find((f) => f.fuente === "archivo")!.enVivo).toBe(false);
  });
});
