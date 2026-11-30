import type { Metadata } from "next";

import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MeetingHeader } from "@/components/meeting-header";
import { RepresentativeForm } from "./representative-form";
import { ParticipantsForm } from "@/app/(app)/meetings/[id]/participants/participants-form";
import { loadMeeting } from "@/app/(app)/meetings/[id]/meeting-context";

export const metadata: Metadata = { title: "Participantes" };

export default async function ParticipantsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail, session } = await loadMeeting(id);
  if (detail.meeting.meeting_kind === "institutional") return <section><MeetingHeader detail={detail} current="participants" /><h2>Participantes institucionales</h2><ul>{detail.participants.map(p => <li key={p.id}>{p.display_name} · {p.position_title} {p.department} {p.chair && "· Presidencia"} {p.secretary && "· Secretaría"} {p.required_signer && "· Firmante"}</li>)}</ul><a href={`/meetings/${id}/record`}>Continuar a consentimiento y grabación</a></section>;
  if (!detail.student) throw new Error("Falta el estudiante de la reunión familiar.");
  const planning = ["scheduled", "ready"].includes(detail.meeting.status) &&
    detail.participants.every(p => p.consent_status === "pending");
  // Quién puede registrar o rectificar al representante: el docente
  // responsable de **esta** reunión, con sesión contra base real.
  //
  // Antes exigía además que la aplicación corriera en direcciones locales, con
  // lo que el formulario no aparecía en el sitio desplegado y el problema que
  // viene a resolver —un representante guardado como «otro participante» que
  // después bloquea las firmas— seguía sin solución para quien usa ACTA PRO de
  // verdad. El control real es este mismo, más las guardas de
  // `register_meeting_representative` en Postgres.
  const puedeRectificar = session.mode === "supabase" && session.profile.id === detail.meeting.teacher_id;
  const candidates = detail.participants.filter(p => p.participant_type === "other" || p.participant_type === "representative");

  const options = [
    {
      key: `teacher|${detail.teacher.id}|${detail.teacher.full_name}`,
      type: "teacher" as const,
      name: detail.teacher.full_name,
      subtitle: "Docente responsable de la reunión",
      required: true,
    },
    ...detail.participants.filter(p => p.participant_type === "other").map(p => ({
      key: `other||${p.display_name}`, type: "other" as const, name: p.display_name, subtitle: "Otro participante", required: false,
    })),
    ...detail.representatives.map((representative) => ({
      key: `representative|${representative.id}|${representative.full_name}`,
      type: "representative" as const,
      name: representative.full_name,
      subtitle: `Representante legal · ${representative.email ?? "sin correo registrado"}`,
      required: false,
    })),
    {
      key: `student|${detail.student.id}|${detail.student.full_name}`,
      type: "student" as const,
      name: detail.student.full_name,
      subtitle: `Estudiante · ${detail.student.grade ?? "sin grado"} ${detail.student.section ?? ""}`,
      required: false,
    },
  ];

  const selected = new Set(
    detail.participants.map(
      (participant) =>
        `${participant.participant_type}|${participant.participant_ref_id ?? ""}|${participant.display_name}`,
    ),
  );

  return (
    <div className="space-y-8">
      <MeetingHeader detail={detail} current="participants" />

      {puedeRectificar && (planning || candidates.length > 0) && !["signed","sent"].includes(detail.meeting.status) && (
        <RepresentativeForm meeting={id} student={{ id: detail.student.id, name: detail.student.full_name }}
          planning={planning} people={candidates.map(p => ({ id: p.id, name: p.display_name }))}
          reps={detail.representatives.map(r => ({ id: r.id, name: r.full_name, email: r.email }))} />
      )}
      <Card className="mx-auto max-w-2xl">
        <CardHeader>
          <CardTitle>Confirme quiénes están presentes</CardTitle>
          <CardDescription>
            Solo las personas marcadas aparecerán en el acta y deberán registrar su consentimiento antes de grabar.
            Si asiste alguien más, agréguelo al final del formulario.
          </CardDescription>
        </CardHeader>
        <CardBody>
          {planning ? <ParticipantsForm
            meetingId={id}
            options={options}
            selectedKeys={[...selected]}
            hasPreviousSelection={detail.participants.length > 0}
          /> : <ul>{detail.participants.map(p => <li key={p.id}>{p.display_name} · {({teacher:"Docente",representative:"Representante legal",student:"Estudiante",other:"Otro participante"})[p.participant_type]}</li>)}</ul>}
        </CardBody>
      </Card>
    </div>
  );
}
