import { signatureMethodLabel } from "@/lib/signature-method";
import type { Metadata } from "next";

import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { MeetingHeader } from "@/components/meeting-header";
import { SignPanel, type Signer } from "@/app/(app)/meetings/[id]/sign/sign-panel";
import { RectifyButton } from "@/app/(app)/meetings/[id]/sign/rectify-button";
import { VersionsHistory } from "@/app/(app)/meetings/[id]/sign/versions-history";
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

  /*
    Todas las versiones del acta, con sus firmas y sus documentos.

    Una rectificación no sustituye a la anterior: conviven en el expediente, y
    si la pantalla enseñara solo la última nadie podría ver qué se corrigió ni
    comparar las huellas. Las firmas se piden por versión porque no se
    comparten: cada persona suscribe el documento que leyó.
  */
  const versiones = await session.repository.listMinutesVersions(id);
  const firmasPorVersion = new Map<string, typeof signatures>();
  const documentosPorVersion = new Map<string, Awaited<ReturnType<typeof session.repository.listDocumentsForMinutes>>>();
  for (const version of versiones) {
    firmasPorVersion.set(
      version.id,
      version.id === record.id ? signatures : await session.repository.listSignatures(version.id),
    );
    documentosPorVersion.set(version.id, await session.repository.listDocumentsForMinutes(version.id));
  }

  // Rectificar solo tiene sentido sobre una versión **sellada**: con firmas o
  // con PDF definitivo. Un acta sin ellas se edita por el camino normal, y
  // confundir las dos cosas llenaría el historial de versiones de ruido.
  const sellada =
    signatures.length > 0 ||
    (documentosPorVersion.get(record.id) ?? []).some((d) => d.kind === "final");
  const esLaUltima = versiones[0]?.id === record.id;
  const yaRectificada = versiones.some((v) => v.supersedes_minutes_id === record.id);

  const institutional = detail.meeting.meeting_kind === "institutional";
  const handwritten = detail.institution.handwriting_authorized === true;
  const rectification = Boolean(record.supersedes_minutes_id);
  const roster = rectification ? await session.repository.listMinutesRoster(record.id) : [];
  const signers: Signer[] = rectification ? roster.filter(person => person.required_signer).map(person => ({
    id: person.id, name: person.display_name, role: person.participant_type,
    roleLabel: [person.position_title, !person.source_participant_id && "Suscribe la rectificación"].filter(Boolean).join(" · ") || ROLE_LABEL[person.participant_type],
  })) : detail.participants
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

      {rectification && record.status === "draft" && <Alert tone="review" title="Rectificación en borrador"><ButtonLink href={`/meetings/${id}/minutes`}>Revisar rectificación</ButtonLink></Alert>}
      {signatures.length > 0 && (
        <ul aria-label="Verificación de las firmas">
          {signatures.map((signature) => (
            <li key={signature.id}>{signature.signer_name} · {signatureMethodLabel(signature.verification_method)}</li>
          ))}
        </ul>
      )}
      {rectification && record.status === "draft" ? null : (institutional || rectification) && !handwritten && !sellada ? <Alert tone="review" title="Autorización institucional pendiente">La institución debe autorizar las firmas manuscritas digitalizadas.</Alert> : !institutional && !rectification && (!hasRepresentative || !verifiedRepresentative) ? (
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
          institutional={institutional || rectification}
          key={record.id}
          verifyIdentity={session.mode === "supabase" && !handwritten}
          minutesId={record.id}
          signers={signers}
          alreadySigned={signatures.length > 0}
          existingDocument={existingDocument}
          emailAvailable={isResendConfigured()}
          representativeEmail={verifiedRepresentative?.email ?? null}
        /></>
      )}
      <VersionsHistory
        meetingId={id}
        versiones={versiones}
        firmasPorVersion={firmasPorVersion}
        documentosPorVersion={documentosPorVersion}
      />

      {sellada && esLaUltima && !yaRectificada && session.mode === "supabase" ? (
        <RectifyButton minutesId={record.id} version={record.version} firmas={signatures.length} />
      ) : null}

    </div>
  );
}
