"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const person = z.object({name:z.string().trim().min(2).max(160),position:z.string().trim().min(2).max(100),
  department:z.string().trim().max(120),chair:z.boolean(),secretary:z.boolean(),required_signer:z.boolean()});
export async function createInstitutional(_prev:string, form:FormData) {
  const session = await requireSession();
  if(session.mode !== "supabase") return "Se requiere una sesión institucional.";
  const names=form.getAll("name");
  const people=names.map((name,i)=>({name,position:form.getAll("position")[i],department:form.getAll("department")[i],
    chair:form.get("chair")===String(i),secretary:form.get("secretary")===String(i),required_signer:form.getAll("signer").includes(String(i))}));
  const parsed=z.object({title:z.string().trim().min(4).max(160),scheduled:z.iso.datetime(),venue:z.string().trim().max(200),reason:z.string().trim().max(600),agenda:z.string().trim().max(2400),people:z.array(person).min(2).max(30)})
    .safeParse({...Object.fromEntries(form),people});
  if(!parsed.success)return "Revise la fecha, el título y los datos de cada participante.";
  const p=parsed.data;
  const {data,error}=await (await createSupabaseServerClient()).rpc("create_institutional_meeting",{p_title:p.title,p_scheduled:p.scheduled,p_venue:p.venue,p_reason:p.reason,p_agenda:p.agenda,p_people:p.people});
  if(error)return "No se pudo crear la reunión. Seleccione presidencia, secretaría y al menos un firmante.";
  redirect("/meetings/"+data+"/participants");
}
