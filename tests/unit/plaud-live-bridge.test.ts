import { describe, expect, it } from "vitest";
import { browserUnavailable, supportsEmbedded } from "@/lib/plaud/live-bridge";

describe("PLAUD Live sin SDK nativo", () => {
  it("nunca marca compatible al NotePin original", () => {
    expect(supportsEmbedded("notepin-original")).toBe(false);
    expect(supportsEmbedded("note-original")).toBe(false);
    expect(supportsEmbedded("unknown")).toBe(false);
    expect(supportsEmbedded("note-pro")).toBe(true);
    expect(supportsEmbedded("notepin-s")).toBe(true);
  });
  it("no inventa capacidades PCM ni un dispositivo conectado", async () => {
    await expect(browserUnavailable.capabilities()).resolves.toMatchObject({
      embeddedAvailable: false, livePcmAvailable: false, recordingControl: false,
    });
    await expect(browserUnavailable.discover()).rejects.toThrow(/navegador/);
    await expect(browserUnavailable.startRecording()).rejects.toThrow(/navegador/);
  });
});
