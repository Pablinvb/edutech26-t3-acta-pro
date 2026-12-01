import type { Metadata } from "next";

import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { MeetingHeader } from "@/components/meeting-header";
import { ConsentPanel } from "@/app/(app)/meetings/[id]/record/consent-panel";
import { PlaudRecordingsPanel } from "./plaud-recordings-panel";
import { CaptureSource } from "@/app/(app)/meetings/[id]/record/capture-source";
import { loadMeeting, requireStage } from "@/app/(app)/meetings/[id]/meeting-context";
import { estadoDeVinculacion } from "@/lib/capture/devices";
import { isDeepgramConfigured, isDemoMode } from "@/lib/env";
import { hasReached } from "@/lib/meeting-state";
import { capturaDisponible } from "@/lib/transcription/sources";

export const metadata: Metadata = { title: "Consentimiento y grabación" };

export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail, session } = await loadMeeting(id);
  requireStage(detail, "ready");

  const localCloud = process.env.NEXT_PUBLIC_APP_URL === "http://127.0.0.1:3188" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321";
  const participants = detail.participants;
  const allGranted =
    participants.length > 0 && participants.every((participant) => participant.consent_status === "granted");
  const alreadyTranscribed = hasReached(detail.meeting.status, "processing");

  return (
    <div className="space-y-8">
      <MeetingHeader detail={detail} current="record" />

      {alreadyTranscribed ? (
        <Alert tone="verified" title="Esta reunión ya fue grabada">
          <p>La transcripción está guardada. Puede continuar con la asignación de hablantes.</p>
          <ButtonLink href={`/meetings/${id}/speakers`} size="sm" className="mt-3">
            Ir a hablantes
          </ButtonLink>
        </Alert>
      ) : null}

      {!allGranted ? (
        <ConsentPanel meetingId={id} participants={participants} />
      ) : (
        <>
          <Alert tone="verified" title="Consentimiento registrado">
            Todas las personas presentes autorizaron la grabación. Elige una fuente de audio para esta reunión.
          </Alert>
          {/*
            La disponibilidad se calcula en el servidor, que es el único que
            sabe si hay credenciales. Mandarla como propiedad evita que el
            cliente tenga que preguntarla y, sobre todo, evita que pueda
            fingirla.
          */}
          {session.mode === "supabase" && process.env.ACTA_PLAUD_CATALOGUE === "true" && <PlaudRecordingsPanel meetingId={id} transcripcionHecha={alreadyTranscribed} />}
          <CaptureSource
            meetingId={id}
            localCloud={localCloud}
            cloudEnabled={localCloud && session.profile.id === process.env.ACTA_PLAUD_TEACHER_ID}
            fuentes={capturaDisponible()}
            vinculacion={estadoDeVinculacion()}
            liveTranscriptionAvailable={isDeepgramConfigured()}
            demoModeAvailable={isDemoMode()}
          />
        </>
      )}
    </div>
  );
}
