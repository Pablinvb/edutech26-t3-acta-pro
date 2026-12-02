begin;
-- The literal copied into provenance is retained as evidence for authorized custodians.
-- The existing audited PLAUD summary reader serves the application.
revoke select on public.minutes_provenance from authenticated;
grant select (minutes_id,source_kind,source_capture_session_id,source_plaud_file_id,
 source_audio_sha256,source_text_sha256,authored_by,authored_at,reviewed_by,reviewed_at,created_at)
 on public.minutes_provenance to authenticated;

create function public.create_minutes_from_source(
 p_meeting uuid, p_actor uuid, p_kind text, p_content jsonb,
 p_capture uuid, p_file text, p_text text, p_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 m public.meetings;
 a public.minutes;
 body public.minutes;
 c public.capture_sessions;
begin
 select * into strict m from public.meetings where id=p_meeting for update;
 if p_actor is distinct from m.teacher_id or not exists(select from public.profiles where id=p_actor and institution_id=m.institution_id) then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if m.status not in ('processing','draft') or p_kind not in ('resumen_plaud','redaccion_humana') then
   raise exception 'La reunión no admite un borrador manual' using errcode='23514';
 end if;
 select * into a from public.minutes where meeting_id=m.id order by version desc limit 1;
 if found then
   if a.status='draft' then return jsonb_build_object('minutes_id',a.id,'reused',true); end if;
   raise exception 'Ya existe un acta aprobada' using errcode='23514';
 end if;
 if p_capture is not null then
   select * into c from public.capture_sessions where id=p_capture and meeting_id=m.id and institution_id=m.institution_id;
   if not found then raise exception 'La captura no pertenece a la reunión' using errcode='23514'; end if;
 end if;
 body := jsonb_populate_record(null::public.minutes,p_content);
 insert into public.minutes(meeting_id,version,generator,summary,meeting_reason,topics_json,facts_json,agreements_json,
 commitments_json,follow_up_json,pending_items_json,contradictions_json,language_flags_json,review_warnings_json)
 values(m.id,1,p_kind,body.summary,body.meeting_reason,body.topics_json,body.facts_json,body.agreements_json,
 body.commitments_json,body.follow_up_json,body.pending_items_json,body.contradictions_json,body.language_flags_json,body.review_warnings_json)
 returning * into a;
 insert into public.minutes_provenance(minutes_id,source_kind,source_capture_session_id,source_plaud_file_id,
 source_audio_sha256,source_text,source_text_sha256,authored_by)
 values(a.id,p_kind,p_capture,p_file,c.audio_sha256,p_text,p_hash,p_actor);
 if m.status='processing' then update public.meetings set status='draft' where id=m.id; end if;
 insert into public.audit_logs(institution_id,actor_id,meeting_id,action,metadata_json)
 values(m.institution_id,p_actor,m.id,'minutes.created_from_source',jsonb_build_object('minutes_id',a.id,'version',a.version,'source_kind',p_kind,'ia_consumida',false));
 return jsonb_build_object('minutes_id',a.id,'reused',false);
end $$;
revoke all on function public.create_minutes_from_source(uuid,uuid,text,jsonb,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.create_minutes_from_source(uuid,uuid,text,jsonb,uuid,text,text,text) to service_role;
commit;
