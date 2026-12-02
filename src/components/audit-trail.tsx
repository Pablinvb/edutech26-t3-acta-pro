import { formatDateTime } from "@/lib/utils";
import type { AuditAction, AuditLog } from "@/lib/types";

const ACTION_LABEL: Record<AuditAction, string> = {
  "minutes.reopened": "Acta reabierta para revisión",
  "minutes.created_from_source": "Acta redactada sin generador de IA",
  "plaud.notes_imported": "Resumen y transcripción de PLAUD importados",
  "plaud.summary_read": "Consulta del resumen de PLAUD",
  "plaud.transcript_read": "Consulta de la transcripción de PLAUD",
  "plaud.outline_read": "Consulta del esquema de PLAUD",
  "plaud.speaker_assigned": "Correspondencia de voz confirmada",
  "minutes.rectification_created": "Rectificación del acta abierta",
  "minutes.rectification_participant_added": "Firmante añadido a la rectificación",
  "minutes.rectification_cancelled": "Rectificación desistida",
  "minutes.rectification_signed": "Acta rectificada firmada",
  "meeting.agenda_restricted": "Agenda trasladada a acceso restringido",
  "meeting.agenda_restricted_read": "Consulta de la agenda restringida",
  "meeting.created": "Reunión creada",
  "representative.registered": "Ficha de representante registrada",
  "representative.rectified": "Vínculo del representante rectificado",
  "student.identity_corrected": "Ficha del estudiante rectificada",
  "meeting.participants_confirmed": "Participantes confirmados",
  "consent.recorded": "Consentimiento registrado",
  "recording.started": "Grabación iniciada",
  "recording.stopped": "Grabación finalizada",
  "transcription.saved": "Transcripción guardada",
  "transcription.recovered": "Transcripción recuperada del audio",
  "speakers.mapped": "Hablantes asignados",
  "minutes.generated": "Borrador de acta generado",
  "minutes.edited": "Acta editada",
  "minutes.approved": "Acta aprobada",
  "minutes.signed": "Acta firmada",
  "commitment.status_changed": "Estado de compromiso actualizado",
  "document.generated": "PDF generado",
  "document.downloaded": "PDF descargado",
  "document.sent": "Acta enviada por correo",
  "google.synced": "Reuniones sincronizadas con Google Calendar",
  "plaud.cloud.imported": "Audio de PLAUD Cloud importado y verificado",
  "capture.opened": "Captura con dispositivo iniciada",
  "capture.cancelled": "Captura cancelada",
  "capture.transcribed": "Captura transcrita",
  "capture.recovered": "Capturas interrumpidas cerradas",
  "plaud.catalogue.synced": "Catálogo de PLAUD sincronizado",
  "plaud.import.requested": "Importación de grabación solicitada",
};

export function AuditTrail({ entries }: { entries: AuditLog[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-ink-muted">Sin eventos registrados todavía.</p>;
  }

  return (
    <ol aria-label="Historial de auditoría" className="relative space-y-4">
      {/* Línea vertical que une los hitos del expediente. */}
      <span aria-hidden className="absolute left-[5px] top-2 bottom-2 w-px bg-line" />
      {entries.map((entry) => (
        <li key={entry.id} className="relative pl-6">
          <span
            aria-hidden
            className="absolute left-0 top-1.5 size-[11px] rounded-full border-2 border-brand-400 bg-canvas-deep"
          />
          <p className="text-sm font-medium text-ink">{ACTION_LABEL[entry.action] ?? entry.action}</p>
          <p className="text-xs text-ink-subtle">{formatDateTime(entry.created_at)}</p>
        </li>
      ))}
    </ol>
  );
}
