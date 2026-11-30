import type { Metadata } from "next";

import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { MeetingKindForm } from "@/app/(app)/meetings/new/meeting-kind-form";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Nueva reunión" };

export default async function NewMeetingPage() {
  const { repository, institution } = await requireSession();
  const students = await repository.listStudents(institution.id);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Nueva reunión</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Seleccione el tipo de reunión para comenzar.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Datos de la reunión</CardTitle>
          <CardDescription>
            Podrá confirmar las personas participantes en el siguiente paso, antes de registrar el consentimiento.
          </CardDescription>
        </CardHeader>
        <CardBody>
          <MeetingKindForm students={students} />
        </CardBody>
      </Card>
    </div>
  );
}
