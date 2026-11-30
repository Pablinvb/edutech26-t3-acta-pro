begin;
alter table public.meetings alter column student_id drop not null,
 add column meeting_kind text not null default 'family',
 add column venue text,
 add column agenda text,
 add constraint meeting_kind_student check ((meeting_kind='family' and student_id is not null) or (meeting_kind='institutional' and student_id is null));
alter table public.institutions add column handwriting_authorized boolean not null default false;
alter table public.meeting_participants add column position_title text, add column department text,
 add column chair boolean not null default false, add column secretary boolean not null default false,
 add column required_signer boolean not null default false;

create table public.handwritten_signatures (
 id uuid primary key default gen_random_uuid(), minutes_id uuid not null references public.minutes(id),
 participant_id uuid not null references public.meeting_participants(id), signer_name text not null,
 signer_role text not null, position_title text, signature_path text not null, signed_at timestamptz not null default now(),
 acceptance_text_version text not null, signed_by uuid not null references public.profiles(id),
 verification_method text not null default 'manuscrita_declarada' check(verification_method='manuscrita_declarada'),
 unique(minutes_id,participant_id)
);
alter table public.handwritten_signatures enable row level security;
revoke all on public.handwritten_signatures from public,anon,authenticated,service_role;
grant select on public.handwritten_signatures to authenticated,service_role;
create policy handwritten_read on public.handwritten_signatures for select to authenticated using
 (exists(select from public.minutes a where a.id=minutes_id and acta_private.can_access_meeting(a.meeting_id)));

alter function acta_private.meeting_can_be_signed(uuid) rename to family_verified_can_be_signed;
create function acta_private.meeting_can_be_signed(target_meeting uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.meetings m
 join lateral (select * from public.minutes where meeting_id=m.id order by version desc limit 1) a on true
 where m.id=target_meeting and a.status='approved' and (
 (m.meeting_kind='family' and acta_private.family_verified_can_be_signed(m.id))
 or exists(select from public.handwritten_signatures h where h.minutes_id=a.id)))
$$;
revoke all on function acta_private.meeting_can_be_signed(uuid) from public, anon;
grant execute on function acta_private.meeting_can_be_signed(uuid) to authenticated,service_role;

create function public.sign_handwritten(p_minutes uuid,p_signatures jsonb,p_version text) returns void
language plpgsql security definer set search_path='' as $$
declare m public.meetings; a public.minutes; p public.meeting_participants; item jsonb; expected int:=0;
begin
 select m0.* into strict m from public.meetings m0 join public.minutes a0 on a0.meeting_id=m0.id where a0.id=p_minutes for update of m0;
 if auth.uid() is null or auth.uid()<>m.teacher_id or not exists(select from public.institutions i join public.profiles t on t.institution_id=i.id where i.id=m.institution_id and i.handwriting_authorized and t.id=auth.uid()) then raise exception 'Firma presencial no autorizada' using errcode='42501'; end if;
 select * into strict a from public.minutes where meeting_id=m.id order by version desc limit 1 for update;
 if a.id<>p_minutes or a.status<>'approved' or m.status<>'approved' or p_version is distinct from 'aceptacion-firma-v1-2026-08' or jsonb_typeof(p_signatures) is distinct from 'array' then raise exception 'Revise el estado y la versión del acta'; end if;
 perform id from public.meeting_participants where meeting_id=m.id for update;
 if m.meeting_kind='family' and (
 (select count(*) from public.meeting_participants where meeting_id=m.id and participant_type='teacher' and participant_ref_id=m.teacher_id)<>1 or
 (select count(*) from public.meeting_participants p0 join public.student_representatives sr on sr.student_id=m.student_id and sr.representative_id=p0.participant_ref_id where p0.meeting_id=m.id and p0.participant_type='representative')<>1) then raise exception 'Docente o representante sin vinculación'; end if;
 for p in select * from public.meeting_participants where meeting_id=m.id and
 (case when m.meeting_kind='institutional' then required_signer else participant_type in ('teacher','representative') end)
 loop
   select value into strict item from jsonb_array_elements(p_signatures) where value->>'participant_id'=p.id::text;
   if p.consent_status<>'granted' or item->'accepted' is distinct from 'true'::jsonb or item->>'signer_name' is distinct from p.display_name or
      not coalesce((item->>'signature_path') ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$',false) or length(item->>'signature_path')>400000 then raise exception 'Firma o aceptación pendiente'; end if;
   insert into public.handwritten_signatures(minutes_id,participant_id,signer_name,signer_role,position_title,signature_path,acceptance_text_version,signed_by)
   values(a.id,p.id,p.display_name,p.participant_type,p.position_title,item->>'signature_path',p_version,auth.uid());
   expected:=expected+1;
 end loop;
 if expected=0 or (m.meeting_kind='family' and expected<>2) or expected<>jsonb_array_length(p_signatures) then raise exception 'Firmantes incorrectos'; end if;
 update public.meetings set status='signed' where id=m.id;
 insert into public.audit_logs(institution_id,actor_id,meeting_id,action,metadata_json) values(m.institution_id,auth.uid(),m.id,'minutes.signed',
 jsonb_build_object('minutes_id',a.id,'version',a.version,'method','manuscrita_declarada','count',expected,'acceptance_text_version',p_version));
end $$;
revoke all on function public.sign_handwritten(uuid,jsonb,text) from public,anon;
grant execute on function public.sign_handwritten(uuid,jsonb,text) to authenticated;
create function public.create_institutional_meeting(p_title text,p_scheduled timestamptz,p_venue text,p_reason text,p_agenda text,p_people jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; meeting uuid:=gen_random_uuid(); person jsonb;
begin
 select * into strict actor from public.profiles where id=auth.uid();
 if actor.role not in ('teacher','admin') or length(trim(p_title)) not between 4 and 160 or p_scheduled is null or
 jsonb_typeof(p_people) is distinct from 'array' or jsonb_array_length(p_people) not between 2 and 30 or
 (select count(*) from jsonb_array_elements(p_people) where value->'chair'='true'::jsonb)<>1 or
 (select count(*) from jsonb_array_elements(p_people) where value->'secretary'='true'::jsonb)<>1 or
 not exists(select from jsonb_array_elements(p_people) where value->'required_signer'='true'::jsonb)
 then raise exception 'Revise participantes, presidencia, secretaría y firmantes'; end if;
 insert into public.meetings(id,institution_id,teacher_id,meeting_kind,title,scheduled_at,venue,reason,agenda,status)
 values(meeting,actor.institution_id,actor.id,'institutional',p_title,p_scheduled,p_venue,p_reason,p_agenda,'ready');
 for person in select * from jsonb_array_elements(p_people) loop
 if coalesce(length(trim(person->>'name')),0) not between 2 and 160 or coalesce(length(trim(person->>'position')),0) not between 2 and 100 then raise exception 'Indique nombre y cargo'; end if;
 insert into public.meeting_participants(meeting_id,participant_type,display_name,position_title,department,chair,secretary,required_signer)
 values(meeting,'other',trim(person->>'name'),trim(person->>'position'),person->>'department',(person->>'chair')::boolean,(person->>'secretary')::boolean,(person->>'required_signer')::boolean);
 end loop;
 insert into public.audit_logs(institution_id,actor_id,meeting_id,action,metadata_json) values(actor.institution_id,actor.id,meeting,'meeting.created',jsonb_build_object('meeting_kind','institutional'));
 return meeting;
end $$;
revoke all on function public.create_institutional_meeting(text,timestamptz,text,text,text,jsonb) from public,anon;
grant execute on function public.create_institutional_meeting(text,timestamptz,text,text,text,jsonb) to authenticated;

create function acta_private.lock_institutional_roster() returns trigger language plpgsql set search_path='' as $$
declare m public.meetings;
begin
 select * into m from public.meetings where id=coalesce(new.meeting_id,old.meeting_id) for update;
 if tg_op='UPDATE' and new.meeting_id is distinct from old.meeting_id then raise exception 'Participación intransferible'; end if;
 if m.meeting_kind='institutional' and m.status not in ('ready','scheduled') and
 (tg_op<>'UPDATE' or (to_jsonb(new)-'speaker_label') is distinct from (to_jsonb(old)-'speaker_label')) then raise exception 'La lista institucional está cerrada'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger lock_institutional_roster before insert or update or delete on public.meeting_participants for each row execute function acta_private.lock_institutional_roster();
commit;
