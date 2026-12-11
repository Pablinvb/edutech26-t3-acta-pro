import type { Metadata } from "next";
import { requireSession } from "@/lib/session";
import AgendaControl from "@/components/agenda/agenda-control";

export const metadata: Metadata = {
  title: "Control de Agenda",
  description: "Gestión centralizada de citas, disponibilidad y horarios de atención docente.",
};

export default async function AgendaPage() {
  await requireSession();

  return <AgendaControl />;
}
