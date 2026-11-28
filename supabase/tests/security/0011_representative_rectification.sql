begin;
do $$
declare
  org uuid := gen_random_uuid();
  actor uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  meeting uuid := gen_random_uuid();
  participant uuid := gen_random_uuid();
  rep uuid;
begin
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into institutions(id,name) values(org,'Institución de prueba');
  insert into profiles(id,full_name,email,role,institution_id) values(actor,'Docente de prueba',actor::text||'@example.invalid','teacher',org);
  insert into students(id,institution_id,full_name) values(student,org,'Estudiante de prueba');
  insert into meetings(id,institution_id,teacher_id,student_id,title,status) values(meeting,org,actor,student,'Reunión de prueba','scheduled');
  insert into meeting_participants(id,meeting_id,participant_type,display_name,speaker_label) values(participant,meeting,'other','Participante de prueba','speaker_1');
  if has_function_privilege('authenticated','public.register_meeting_representative(uuid,uuid,uuid,uuid,uuid,text,text,text,boolean)','EXECUTE') then raise exception 'Permiso directo indebido'; end if;
  begin
    perform register_meeting_representative(meeting,gen_random_uuid(),student,participant,null,'Persona de prueba',null,'Representante legal',true);
    raise exception using errcode='XX000',message='Se aceptó otro docente';
  exception when raise_exception then null;
  end;
  rep := register_meeting_representative(meeting,actor,student,null,null,'Persona de prueba',null,'Representante legal',true);
  perform register_meeting_representative(meeting,actor,student,participant,rep,null,null,null,true);
  if not exists(select from meeting_participants where id=participant and participant_type='representative' and participant_ref_id=rep and speaker_label='speaker_1' and consent_status='pending') then raise exception 'Rectificación inconsistente'; end if;
  if not exists(select from student_representatives where student_id=student and representative_id=rep) then raise exception 'Falta el vínculo'; end if;
  perform register_meeting_representative(meeting,actor,student,participant,rep,null,'prueba@example.invalid',null,true);
  if not exists(select from representatives where id=rep and email='prueba@example.invalid') then raise exception 'Falta el correo'; end if;
  if not exists(select from audit_logs where meeting_id=meeting and action='representative.rectified' and metadata_json->>'previous_role'='other') then raise exception 'Falta auditoría'; end if;
end $$;
select 'PASA registro, rectificación, conservación, autorización, correo y auditoría';
rollback;