import type { ResultadoTranscripcion } from "@/lib/capture/flow";
import { avanzar, type CaptureSession } from "@/lib/capture/repository";
import type { Session } from "@/lib/session";

/**
 * Guarda los segmentos normalizados y cierra la captura.
 *
 * El orden importa: primero los segmentos, después el estado. Si se hiciera al
 * revés y fallara el guardado, la sesión diría `completed` sin que exista ni
 * una intervención, y la pantalla de hablantes recibiría una reunión vacía sin
 * ninguna pista de por qué.
 *
 * Los segmentos van a `transcript_segments`, que es donde ya acaban los de
 * Deepgram. Desde ahí el flujo sigue siendo el de siempre —asignar hablantes,
 * generar el acta— y este módulo no interviene más. **No resume, no interpreta
 * y no escribe nada del acta.**
 *
 * Está en un módulo propio porque hay dos caminos que llegan aquí: el servidor
 * pidiendo la transcripción, y ACTA PRO Connect entregando la que obtuvo él
 * mismo. Que los dos terminen por el mismo sitio es lo que garantiza que una
 * captura completada signifique lo mismo en ambos casos.
 */
export async function completarCaptura(
  session: Session,
  sesion: CaptureSession,
  proveedor: "deepgram" | "plaud" | "simulado",
  resultado: ResultadoTranscripcion,
) {
  const guardados = await session.repository.replaceSegments(
    sesion.meeting_id,
    resultado.segments.map((segmento) => ({
      speaker_label: segmento.speaker,
      start_seconds: segmento.start,
      end_seconds: segmento.end,
      text: segmento.text,
      confidence: segmento.confidence,
      is_final: true,
    })),
  );

  const cerrada = await avanzar(sesion, "transcription.completed", {
    proveedor,
    intervenciones: guardados.length,
  });

  await session.repository.appendAudit({
    institution_id: sesion.institution_id,
    actor_id: session.profile.id,
    meeting_id: sesion.meeting_id,
    action: "capture.transcribed",
    metadata_json: {
      session_id: sesion.id,
      proveedor,
      // Que quede en el rastro, no solo en la respuesta: quien lea esto dentro
      // de meses tiene que saber si ese texto salió de una reunión real.
      simulado: resultado.simulado,
      intervenciones: guardados.length,
    },
  });

  return {
    estado: cerrada.state,
    proveedor,
    simulado: resultado.simulado,
    duracion: resultado.duration,
    intervenciones: guardados.length,
    segmentos: guardados.map((segmento) => ({
      id: segmento.id,
      speaker: segmento.speaker_label,
      start: segmento.start_seconds,
      end: segmento.end_seconds,
      text: segmento.text,
    })),
  };
}
