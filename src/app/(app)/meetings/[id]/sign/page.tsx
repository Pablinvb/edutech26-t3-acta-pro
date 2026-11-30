import { signatureMethodLabel } from "@/lib/signature-method";
import type { Metadata } from "next";

import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { MeetingHeader } from "@/components/meeting-header";
import { SignPanel, type Signer } from "@/app/(app)/meetings/[id]/sign/sign-panel";
import { loadMeeting, requireStage } from "@/app/(app)/meetings/[id]/meeting-context";
import { isResendConfigured } from "@/lib/env";
import { contentFingerprint, buildDocumentCode } from "@/lib/pdf/render";

export const metadata: Metadata = { title: "Firmas y PDF" };

const ROLE_LABEL: Record<string, string> = {
  teacher: "Docente",
  representative: "Representante",
  student: "Estudiante",
  other: "Otra persona participante",
};

export default async function SignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { session, detail } = await loadMeeting(id);
  requireStage(detail, "approved");

  const record = await session.repository.getLatestMinutes(id);
  if (!record) {
    return (
      <div className="space-y-8">
        <MeetingHeader detail={detail} current="sign" />
        <Alert tone="danger" title="No hay acta aprobada">
          Genere y apruebe el acta antes de firmar.
        </Alert>
      </div>
    );
  }

  const [signatures, documents] = await Promise.all([
    session.repository.listSignatures(record.id),
    session.repository.listDocuments(detail.institution.id, { studentId: detail.student?.id }),
  ]);

  const institutional = detail.meeting.meeting_kind === "institutional";
  const handwritten = detail.institution.handwriting_authorized === true;
  const signers: Signer[] = detail.participants
    .filter((participant) => institutional ? participant.required_signer : participant.participant_type !== "student")
    .map((participant) => ({
      id: participant.id,
      name: participant.display_name,
      role: participant.participant_type,
      roleLabel: participant.position_title ?? ROLE_LABEL[participant.participant_type] ?? "Participante",
    }));

  const existing = documents.find((item) => item.document.minutes_id === record.id && item.document.kind === "final")?.document ?? null;
  const content = record.edited_content ?? record.content;

  const existingDocument = existing
    ? {
        documentId: existing.id,
        documentCode: existing.document_code,
        sha256: existing.sha256,
        contentSha256: contentFingerprint({
          documentCode: buildDocumentCode(detail, record.version),
          version: record.version,
          meetingId: id,
          content,
          signerNames: signatures.map((signature) => signature.signer_name),
        }),
        downloadUrl: `/api/documents/download/${existing.id}`,
      }
    : null;

  const signingReps = detail.participants.filter(p => p.participant_type === "representative");
  const hasRepresentative = signers.some((signer) => signer.role === "representative");
  const otherParticipants = detail.participants.filter(p => p.participant_type === "other");
  const linkedRepresentatives = detail.representatives;
  const signingRepresentative = signingReps.length === 1 ? signingReps[0] : undefined;
  const verifiedRepresentative = signingRepresentative && linkedRepresentatives.find(r => r.id === signingRepresentative.participant_ref_id);

  return (
    <div className="space-y-8">
      <MeetingHeader detail={detail} current="sign" />

      {signatures.length > 0 && (
        <ul aria-label="Verificación de las firmas">
          {signatures.map((signature) => (
            <li key={signature.id}>{signature.signer_name} · {signatureMethodLabel(signature.verification_method)}</li>
          ))}
        </ul>
      )}
      {institutional && !handwritten ? <Alert tone="review" title="Autorización institucional pendiente">La institución debe autorizar las firmas manuscritas digitalizadas.</Alert> : !institutional && (!hasRepresentative || !verifiedRepresentative) ? (
        <Alert tone="danger" title="Falta vincular al representante para la firma">
          <p>La persona registrada como «Otro participante» no es reconocida como representante legal.
            No se ha borrado a nadie: ACTA PRO conserva su participación y sus intervenciones, pero
            la firma exige el rol «Representante» asociado al estudiante y un correo registrado
            para enviar el código de verificación.</p>
          {otherParticipants.length > 0 ? (
            <p className="mt-2">Participantes registrados como «Otro»:
              {" "}{otherParticipants.map(p => p.display_name).join(", ")}.
              Confirme quién es legalmente el representante antes de corregir su rol.</p>
          ) : null}
          {linkedRepresentatives.length > 0 ? (
            <p className="mt-2">Representantes registrados para el estudiante:
              {" "}{linkedRepresentatives.map(r => r.full_name).join(", ")}.
              Es necesario asociar el participante correcto sin perder su consentimiento ni sus hablantes.</p>
          ) : (
            <p className="mt-2">No consta un representante del estudiante con correo registrado.
              Primero hay que registrar y verificar esa relación; cambiar únicamente la etiqueta
              no sería suficiente para habilitar una firma auténtica.</p>
          )}
          <p className="mt-2">No vuelva a confirmar la lista de participantes de una reunión aprobada:
            podría reemplazar participantes y alterar la asociación con la transcripción. La corrección
            debe realizarse mediante un flujo de rectificación con auditoría.</p>
          <ButtonLink href={`/meetings/${id}/participants`} size="sm" className="mt-3">
            Consultar participantes
          </ButtonLink>
        </Alert>
      ) : (
        <>{!institutional && !handwritten && verifiedRepresentative && !verifiedRepresentative.email && <Alert tone="review" title="Falta el correo del representante">
          {verifiedRepresentative.full_name} está vinculado al estudiante. Registre el correo comprobado para solicitar el código.
          <ButtonLink href={`/meetings/${id}/participants`} size="sm" className="mt-3">Completar ficha del representante</ButtonLink>
        </Alert>}
        <SignPanel
          handwritten={handwritten}
          institutional={institutional}
          verifyIdentity={session.mode === "supabase" && !handwritten}
          minutesId={record.id}
          signers={signers}
          alreadySigned={signatures.length > 0}
          existingDocument={existingDocument}
          emailAvailable={isResendConfigured()}
          representativeEmail={verifiedRepresentative?.email ?? null}
        /></>
      )}
    </div>
  );
}
