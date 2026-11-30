"use client";
import { useActionState, useState } from "react";
import { NewMeetingForm } from "./new-meeting-form";
import { createInstitutional } from "./institutional-action";
import type { Student } from "@/lib/types";
import { Button } from "@/components/ui/button";

export function MeetingKindForm({students}:{students:Student[]}) {
  const [kind,select]=useState("family");
  const [count,setCount]=useState(2);
  const [date,setDate]=useState("");
  const [error,action,busy]=useActionState(createInstitutional,"");
  const input="block w-full rounded border border-line p-2";
  return <><label>Tipo de reunión<select className={input} value={kind} onChange={e=>select(e.target.value)}>
    <option value="family">Reunión con padres de familia</option><option value="institutional">Reunión institucional</option>
  </select></label>{kind==="family"?<NewMeetingForm students={students}/>:<form action={action} className="mt-5 space-y-4">
    <label>Título<input className={input} required name="title" minLength={4} maxLength={160}/></label>
    <label>Fecha y hora local<input className={input} type="datetime-local" required onChange={e=>setDate(e.target.value)}/></label>
    <input type="hidden" name="scheduled" value={date && Number.isFinite(Date.parse(date))?new Date(date).toISOString():""}/>
    <label>Lugar<input className={input} name="venue" required/></label><label>Motivo y objetivos<textarea className={input} name="reason" required/></label>
    <label>Orden del día<textarea className={input} name="agenda" required/></label>
    <datalist id="positions">{["Rector","Vicerrector","Director","Coordinador","Docente","Administrativo","Secretario","Invitado"].map(x=><option key={x}>{x}</option>)}</datalist>
    {Array.from({length:count},(_,i)=><fieldset key={i} className="space-y-2 rounded border border-line p-3"><legend>Participante {i+1}</legend>
      <label>Nombre completo<input className={input} name="name" required/></label><label>Cargo<input className={input} name="position" list="positions" required/></label>
      <label>Departamento<input className={input} name="department"/></label>
      <label><input type="radio" name="chair" required value={i}/> Presidencia </label>
      <label><input type="radio" name="secretary" required value={i}/> Secretaría </label>
      <label><input type="checkbox" name="signer" value={i}/> Firma requerida</label>
    </fieldset>)}
    <Button type="button" disabled={count>=30} onClick={()=>setCount(count+1)}>Agregar participante</Button>
    {error && <p role="alert">{error}</p>} <Button disabled={busy}>Crear reunión institucional</Button>
  </form>}</>;
}
