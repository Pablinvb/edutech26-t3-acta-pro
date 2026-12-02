import type { Metadata } from "next";

import { ButtonLink } from "@/components/ui/button";
import { hasReached } from "@/lib/meeting-state";
import { isAnthropicConfigured } from "@/lib/env";
import { proveedorConfigurado } from "@/lib/anthropic/provider";
import { Alert } from "@/components/ui/alert";
import { MeetingHeader } from "@/components/meeting-header";
import { SpeakersForm } from "@/app/(app)/meetings/[id]/speakers/speakers-form";
import { ActaPreparationPanel } from "@/app/(app)/meetings/[id]/speakers/acta-preparation-panel";
import { PlaudInterventionsPanel } from "@/app/(app)/meetings/[id]/speakers/plaud-interventions-panel";
import { PlaudSummaryPanel } from "@/app/(app)/meetings/[id]/speakers/plaud-summary-panel";
import { PlaudTabs } from "@/app/(app)/meetings/[id]/speakers/plaud-tabs";
import { loadMeeting, requireStage } from "@/app/(app)/meetings/[id]/meeting-context";
import {
  bloquesGuardados,
  correspondenciasVoz,
  metadatosPlaud,
  resumenGuardado,
  vocesDetectadas,
} from "@/lib/plaud/notes-repository";
import { analizarResumen } from "@/lib/plaud/resumen";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Hablantes" };

export default async function SpeakersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, detail } = await loadMeeting(id);
  requireStage(detail, "processing");

  if (hasReached(detail.meeting.status, "approved")) {
    return (
      <div className="space-y-8">
        <MeetingHeader detail={detail} current="speakers" />
        <Alert tone="verified" title="El acta ya está aprobada">
          <p>La transcripción y la asignación de hablantes corresponden al acta aprobada.</p>
          <ButtonLink href={`/meetings/${id}/minutes`} className="mt-3">Revisar acta aprobada</ButtonLink>
        </Alert>
      </div>
    );
  }

  const segments = await session.repository.listSegments(id);
  const labels = [...new Set(segments.map((segment) => segment.speaker_label))].sort();

  /*
    El contenido de PLAUD, si esta reunión lo tiene importado.

    Se lee con la sesión de la persona, nunca con el rol de servicio: las
    funciones de Postgres comprueban que sea el docente responsable y dejan
    constancia de cada consulta al contenido confidencial. Los metadatos y las
    voces no son sensibles; el resumen sí, y por eso se pide aquí una sola vez
    y la pantalla lo muestra solo cuando se abre su apartado.
  */
  const db = session.mode === "supabase" ? await createSupabaseServerClient() : null;
  const plaud = db ? await metadatosPlaud(db, id) : null;
  const voces = db && plaud ? await vocesDetectadas(db, id) : [];
  const bloques = db && plaud ? await bloquesGuardados(db, id) : [];
  const correspondencias = db && plaud ? await correspondenciasVoz(db, plaud.id) : [];
  const resumenCrudo = db && plaud ? await resumenGuardado(db, id).catch(() => null) : null;
  const resumen = resumenCrudo ? analizarResumen(resumenCrudo) : null;
  const actaExistente = await session.repository.getLatestMinutes(id);

  const participantesParaVoces = detail.participants.map((p) => ({
    id: p.id,
    display_name: p.display_name,
    position_title: p.position_title ?? null,
    required_signer: p.required_signer ?? false,
  }));
  const vocesPorRevisar = voces.filter(
    (v) => !correspondencias.some((c) => c.speaker_label === v.speaker_label),
  ).length;

  const samples = labels.map((label) => ({
    label,
    count: segments.filter((segment) => segment.speaker_label === label).length,
    excerpt:
      segments
        .filter((segment) => segment.speaker_label === label)
        .sort((a, b) => b.text.length - a.text.length)[0]?.text ?? "",
    assignedTo: detail.participants.find((p) => p.speaker_label === label)?.id ?? "",
  }));

  return (
    <div className="space-y-8">
      <MeetingHeader detail={detail} current="speakers" />

      <Alert tone="review" title="La identificación de voz no es biométrica">
        El sistema separa la conversación en hablantes distintos (<code>speaker_0</code>, <code>speaker_1</code>…),
        pero no reconoce quién es cada persona. Usted confirma la correspondencia y puede corregirla cuando quiera.
      </Alert>

      {/*
        Cuando PLAUD aportó su contenido, manda él: en la reunión que motivó
        esto, Deepgram dio cinco intervenciones y dos voces para 134 minutos con
        nueve personas, y PLAUD mil trescientas noventa y seis con diez voces.
        Los segmentos de Deepgram siguen abajo como evidencia independiente, y
        se dice cuál es cuál en lugar de mezclarlas.
      */}
      {plaud ? (
        <PlaudTabs
          avisoDeVoces={vocesPorRevisar}
          intervenciones={
            <PlaudInterventionsPanel
              meetingId={id}
              voces={voces}
              participantes={participantesParaVoces}
              correspondenciasIniciales={correspondencias.map((c) => ({
                speaker_label: c.speaker_label,
                participant_id: c.participant_id,
              }))}
              audioUrl={null}
            />
          }
          resumen={<PlaudSummaryPanel resumen={resumen} bloques={bloques} confidencial />}
          preparacion={
            <ActaPreparationPanel
              meetingId={id}
              resumen={resumen}
              participantes={participantesParaVoces}
              capturaId={plaud.capture_session_id}
              plaudFileId={plaud.plaud_file_id}
              iaDisponible={proveedorConfigurado() === "anthropic" && isAnthropicConfigured()}
              yaHayActa={Boolean(actaExistente)}
            />
          }
        />
      ) : null}

      {segments.length === 0 ? (
        plaud ? (
          <Alert tone="info" title="Sin transcripción de Deepgram">
            Esta reunión no tiene segmentos de Deepgram. El contenido de arriba proviene del
            dispositivo PLAUD, y el acta lo declarará así.
          </Alert>
        ) : (
          <Alert tone="danger" title="No hay transcripción">
            No se guardaron intervenciones para esta reunión. Vuelva al paso de grabación e intente de nuevo.
          </Alert>
        )
      ) : (
        <>
          {plaud ? (
            <Alert tone="review" title="Transcripción de Deepgram · evidencia independiente">
              {segments.length} segmento(s) con {labels.length} voz/voces. Se conserva intacta y por
              separado del contenido de PLAUD: cada fuente mantiene su procedencia.
            </Alert>
          ) : null}
          <SpeakersForm usesClaude={proveedorConfigurado() === "anthropic" && isAnthropicConfigured()} meetingId={id} speakers={samples} participants={detail.participants} />
        </>
      )}
    </div>
  );
}
