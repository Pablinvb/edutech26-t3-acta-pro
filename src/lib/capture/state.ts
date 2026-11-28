/**
 * Máquina de estados de una sesión de captura con dispositivo externo.
 *
 * Es deliberadamente paralela a la de la reunión (`meeting-state.ts`) y sigue
 * la misma regla: **la interfaz solo oculta acciones, el servidor las
 * rechaza**. Una aplicación móvil que informe de un estado imposible no
 * consigue que el servidor lo acepte.
 *
 * El orden normal es
 *
 *   disconnected → connecting → connected → recording
 *                → transferring → transcribing → completed
 *
 * y desde casi cualquier punto se puede caer a `failed`, porque un dispositivo
 * físico se apaga, se aleja o se queda sin batería a mitad.
 */

export const CAPTURE_STATES = [
  "disconnected",
  "connecting",
  "connected",
  "recording",
  "transferring",
  "transcribing",
  "completed",
  "failed",
] as const;

export type CaptureState = (typeof CAPTURE_STATES)[number];

const TRANSITIONS: Record<CaptureState, CaptureState[]> = {
  disconnected: ["connecting", "failed"],
  // Se puede abandonar el emparejamiento sin haber llegado a conectar.
  connecting: ["connected", "disconnected", "failed"],
  // Conectado sin grabar: se puede soltar el dispositivo sin consecuencias.
  connected: ["recording", "disconnected", "failed"],
  // Al detener la grabación empieza la transferencia. No se vuelve a
  // `connected` desde aquí: hay audio de por medio y descartarlo en silencio
  // sería perder material de una reunión que ya ocurrió.
  recording: ["transferring", "failed"],
  transferring: ["transcribing", "failed"],
  transcribing: ["completed", "failed"],
  // Terminal.
  completed: [],
  // Un fallo se puede reintentar desde el principio, pero no saltar al medio:
  // reintentar la transferencia sin volver a conectar es lo que deja sesiones
  // colgadas para siempre.
  failed: ["connecting", "disconnected"],
};

/**
 * Estados en los que ya se gastó algo que cuesta dinero o no se puede repetir.
 * Sirve para decidir si un fallo merece reintento automático o intervención.
 */
export const ESTADOS_CON_COSTE: CaptureState[] = ["transcribing", "completed"];

export function puedeTransicionar(desde: CaptureState, hasta: CaptureState): boolean {
  if (desde === hasta) return true;
  return TRANSITIONS[desde].includes(hasta);
}

export class TransicionDeCapturaInvalida extends Error {
  constructor(
    readonly desde: CaptureState,
    readonly hasta: CaptureState,
  ) {
    super(`Transición de captura inválida: ${desde} -> ${hasta}`);
    this.name = "TransicionDeCapturaInvalida";
  }
}

export function exigirTransicion(desde: CaptureState, hasta: CaptureState): void {
  if (!puedeTransicionar(desde, hasta)) {
    throw new TransicionDeCapturaInvalida(desde, hasta);
  }
}

/** ¿El estado admite todavía algún cambio, o la sesión terminó? */
export function esTerminal(estado: CaptureState): boolean {
  return TRANSITIONS[estado].length === 0;
}
