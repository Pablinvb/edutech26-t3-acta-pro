"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardTitle, CardHeader } from "@/components/ui/card";
import { saveRepresentative } from "./representative-action";

type Option = { id: string; name: string };
export function RepresentativeForm({ meeting, student, people, reps, planning }: {
  meeting: string; student: Option; people: Option[]; reps: (Option & { email: string | null })[]; planning: boolean;
}) {
  const [result, submit, pending] = useActionState(saveRepresentative, { message: "" });
  const [rep, choose] = useState(reps[0]?.id ?? "");
  const selected = reps.find(r => r.id === rep);
  const control = "block w-full rounded-card border border-line p-2";
  return <Card><CardHeader><CardTitle>Representante legal de {student.name}</CardTitle></CardHeader><CardBody>
    <form action={submit} className="space-y-4">
      <input type="hidden" name="meeting" value={meeting} /><input type="hidden" name="student" value={student.id} />
      <label className="block">Participación en esta reunión<select className={control} name="participant" required={!planning}>
        {planning && <option value="">Registrar la ficha antes de confirmar asistencia</option>}
        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <label className="block">Ficha de representante<select name="rep" className={control} value={rep} onChange={e => choose(e.target.value)}>
        <option value="">Crear ficha de representante</option>{reps.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select></label>
      <label hidden={!!rep}>Nombre completo del representante<input name="name" className={control} required={!rep} maxLength={160} /></label>
      <label hidden={!!rep}>Relación legal con el estudiante<input name="relationship" className={control} required={!rep} maxLength={120} /></label>
      {selected?.email ? <><p>Correo registrado: {selected.email}</p><input type="hidden" name="email" value="" /></> :
        <label className="block">Correo comprobado del representante<input type="email" name="email" className={control} maxLength={254} />
          <span className="text-xs">Si está pendiente, deja el campo vacío. Se requiere el correo para solicitar el código de firma.</span></label>}
      <label className="flex gap-2"><input type="checkbox" name="confirmed" required />Confirmo la identidad del representante y su relación legal con {student.name}.</label>
      <Button disabled={pending}>{pending ? "Guardando…" : "Guardar vínculo de representante"}</Button>
      <p role="status">{result.message}</p>
    </form>
  </CardBody></Card>;
}
