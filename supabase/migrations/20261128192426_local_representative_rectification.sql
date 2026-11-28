begin;

-- Solo el servidor llama esta operación tras autenticar al docente.
create function public.register_meeting_representative(
  p_meeting uuid, p_actor uuid, p_student uuid, p_participant uuid,
  p_rep uuid, p_name text, p_email text, p_relationship text, p_confirmed boolean
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  m public.meetings;
  person public.meeting_participants;
  rep public.representatives;
  action_name text;
begin
  select * into strict m from public.meetings where id=p_meeting for update;
  if p_confirmed is not true or m.teacher_id is distinct from p_actor or m.student_id is distinct from p_student or
     not exists(select from public.profiles where id=p_actor and institution_id=m.institution_id) then
    raise exception 'Se requiere confirmación del docente responsable para este estudiante.';
  end if;
  perform 1 from public.students where id=m.student_id and institution_id=m.institution_id for update;
  if not found then raise exception 'Estudiante no disponible.'; end if;
  if m.status in ('signed','sent') or exists(select from public.signatures s join public.minutes a on a.id=s.minutes_id where a.meeting_id=m.id)
     or exists(select from public.documents where meeting_id=m.id and kind='final') then
    raise exception 'El expediente ya tiene firmas o un PDF definitivo.';
  end if;
  if p_participant is null and m.status not in ('scheduled','ready') then
    raise exception 'Seleccione al participante existente para rectificar el expediente.';
  end if;
  if p_participant is not null then
    select * into strict person from public.meeting_participants where id=p_participant and meeting_id=m.id for update;
    if person.participant_type <> 'other' and not (person.participant_type='representative' and p_rep is not null and person.participant_ref_id=p_rep) then
      raise exception 'Solo se puede rectificar otro participante o completar su ficha vinculada.';
    end if;
    if exists(select from public.meeting_participants where meeting_id=m.id and participant_type='representative' and id<>person.id) then
      raise exception 'Ya existe un representante en esta reunión.';
    end if;
  end if;
  p_email:=nullif(lower(trim(p_email)),'');
  if p_email is not null and (length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then
    raise exception 'Correo no válido.';
  end if;
  if p_rep is null then
    p_name:=trim(p_name); p_relationship:=trim(p_relationship);
    if coalesce(length(p_name),0) not between 2 and 160 or coalesce(length(p_relationship),0) not between 2 and 120 then
      raise exception 'Complete el nombre y la relación legal confirmados.';
    end if;
    if exists(select from public.student_representatives sr join public.representatives r on r.id=sr.representative_id
       where sr.student_id=m.student_id and (lower(r.full_name)=lower(p_name) or lower(r.email)=p_email)) then
      raise exception 'Seleccione la ficha que ya está vinculada al estudiante.';
    end if;
    insert into public.representatives(full_name,email) values(p_name,p_email) returning * into rep;
    insert into public.student_representatives(student_id,representative_id,relationship) values(m.student_id,rep.id,p_relationship);
  else
    select r.* into strict rep from public.representatives r join public.student_representatives sr on sr.representative_id=r.id
      where r.id=p_rep and sr.student_id=m.student_id for update of r;
    if p_email is not null and p_email is distinct from lower(rep.email) then
      if rep.email is not null or exists(select from public.student_representatives where representative_id=rep.id and student_id<>m.student_id) then
        raise exception 'Esta operación no sustituye un correo existente o compartido.';
      end if;
      update public.representatives set email=p_email where id=rep.id returning * into rep;
    end if;
  end if;
  if p_participant is not null then
    update public.meeting_participants set participant_type='representative',participant_ref_id=rep.id,display_name=rep.full_name where id=person.id;
  end if;
  action_name:=case when p_participant is null then 'representative.registered' else 'representative.rectified' end;
  insert into public.audit_logs(institution_id,actor_id,meeting_id,action,metadata_json)
    values(m.institution_id,p_actor,m.id,action_name,jsonb_build_object('student_id',m.student_id,'participant_id',p_participant,
      'representative_id',rep.id,'previous_role',person.participant_type,'previous_name',person.display_name,
      'previous_ref',person.participant_ref_id,'teacher_confirmed',true,'email_registered',rep.email is not null));
  return rep.id;
end $$;
revoke all on function public.register_meeting_representative(uuid,uuid,uuid,uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.register_meeting_representative(uuid,uuid,uuid,uuid,uuid,text,text,text,boolean) to service_role;
commit;
