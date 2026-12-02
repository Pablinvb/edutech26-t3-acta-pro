begin;
create function public.commit_plaud_import(p_meta jsonb,p_summary text,p_transcript text,p_outline text,p_segments jsonb,p_blocks jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  incoming public.plaud_recording_notes := jsonb_populate_record(null::public.plaud_recording_notes,p_meta);
  stored public.plaud_recording_notes;
begin
  perform 1 from public.meetings m where m.id=incoming.meeting_id and m.teacher_id=incoming.imported_by
    and m.teacher_id=incoming.teacher_id and m.institution_id=incoming.institution_id for update;
  if not found then raise exception 'Acceso denegado' using errcode='42501'; end if;
  select * into stored from public.plaud_recording_notes
    where meeting_id=incoming.meeting_id and plaud_file_id=incoming.plaud_file_id for update;
  if found and p_transcript is not null and stored.transcript_sha256 is distinct from incoming.transcript_sha256
    and exists(select from public.plaud_speaker_map where notes_id=stored.id)
    then raise exception 'La transcripción existente tiene voces revisadas' using errcode='23514'; end if;

  insert into public.plaud_recording_notes as n (institution_id,meeting_id,teacher_id,plaud_file_id,capture_session_id,
    recording_title,recorded_at,duration_seconds,device_serial,summary_section_count,summary_task_count,
    summary_sha256,transcript_sha256,outline_sha256,audio_sha256,imported_by)
  values(incoming.institution_id,incoming.meeting_id,incoming.teacher_id,incoming.plaud_file_id,incoming.capture_session_id,
    incoming.recording_title,incoming.recorded_at,incoming.duration_seconds,incoming.device_serial,incoming.summary_section_count,
    incoming.summary_task_count,incoming.summary_sha256,incoming.transcript_sha256,incoming.outline_sha256,incoming.audio_sha256,incoming.imported_by)
  on conflict(meeting_id,plaud_file_id) do update set
    capture_session_id=coalesce(n.capture_session_id,excluded.capture_session_id),
    recording_title=coalesce(excluded.recording_title,n.recording_title),
    recorded_at=coalesce(excluded.recorded_at,n.recorded_at),
    duration_seconds=coalesce(excluded.duration_seconds,n.duration_seconds),
    device_serial=coalesce(excluded.device_serial,n.device_serial),
    summary_section_count=case when p_summary is null then n.summary_section_count else excluded.summary_section_count end,
    summary_task_count=case when p_summary is null then n.summary_task_count else excluded.summary_task_count end,
    summary_sha256=coalesce(excluded.summary_sha256,n.summary_sha256),
    transcript_sha256=coalesce(excluded.transcript_sha256,n.transcript_sha256),
    outline_sha256=coalesce(excluded.outline_sha256,n.outline_sha256),
    audio_sha256=coalesce(n.audio_sha256,excluded.audio_sha256),
    imported_at=now()
  returning * into stored;

  perform public.guardar_contenido_plaud(stored.id,p_summary,p_transcript,p_outline,p_segments,p_blocks);
  insert into public.audit_logs(institution_id,actor_id,meeting_id,action,metadata_json)
  values(stored.institution_id,incoming.imported_by,stored.meeting_id,'plaud.notes_imported',
    jsonb_build_object('notes_id',stored.id,'summary_sha256',stored.summary_sha256,'transcript_sha256',stored.transcript_sha256));
  return stored.id;
end $$;
revoke all on function public.commit_plaud_import(jsonb,text,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commit_plaud_import(jsonb,text,text,text,jsonb,jsonb) to service_role;
commit;
