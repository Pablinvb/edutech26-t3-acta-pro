/**
 * Adaptador entre el UI de ACTA PRO y una aplicacion Capacitor con SDK autorizado.
 * No crea dispositivos ficticios ni comunica directamente con un NotePin 880.
 * Mantener la deteccion de capacidades como fuente de verdad.
 */
export type PlaudDeviceFamily = "note-pro" | "notepin-s" | "notepin-original" | "note-original" | "unknown";
export interface PlaudLiveCapabilities {
  embeddedAvailable: boolean;
  recordingControl: boolean;
  livePcmAvailable: boolean;
  canTransferCompletedRecording: boolean;
  reason: string | null;
}
export interface PlaudDiscoveredDevice {
  opaqueId: string; // solo el puente nativo conoce el identificador BLE
  family: PlaudDeviceFamily;
  displayName: string;
}
export interface PlaudLiveBridge {
  capabilities(): Promise<PlaudLiveCapabilities>;
  discover(): Promise<PlaudDiscoveredDevice[]>;
  connect(opaqueId: string): Promise<void>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<void>;
  transferLatestRecording(): Promise<{ localUri: string; durationSeconds: number }>;
}
/** El 880 queda excluido por la propia documentacion Embedded de PLAUD. */
export function supportsEmbedded(family: PlaudDeviceFamily): boolean {
  return family === "note-pro" || family === "notepin-s";
}
/**
 * El navegador por si solo NO puede dar soporte Embedded.
 * Este adaptador falla de manera explicita, nunca devuelve una conexion simulada.
 */
export const browserUnavailable: PlaudLiveBridge = {
  async capabilities() {
    return { embeddedAvailable: false, recordingControl: false, livePcmAvailable: false,
      canTransferCompletedRecording: false,
      reason: "Necesita aplicación móvil Capacitor con SDK PLAUD autorizado y un modelo compatible (Note Pro/NotePin S)." };
  },
  async discover() { throw new Error("PLAUD Live no está disponible en este navegador."); },
  async connect() { throw new Error("PLAUD Live no está disponible en este navegador."); },
  async startRecording() { throw new Error("PLAUD Live no está disponible en este navegador."); },
  async stopRecording() { throw new Error("PLAUD Live no está disponible en este navegador."); },
  async transferLatestRecording() { throw new Error("PLAUD Live no está disponible en este navegador."); },
};
