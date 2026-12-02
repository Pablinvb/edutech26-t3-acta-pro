-- Una reimportación parcial no borra lo que no trae.
--
-- ## El defecto
--
-- `guardar_contenido_plaud` escribía las tres piezas con `on conflict do
-- update set summary_text = excluded.summary_text`, de modo que reimportar
-- trayendo solo la transcripción **anulaba el resumen** que ya estaba guardado.
--
-- No es hipotético: lo encontró la prueba de extremo a extremo. El agente
-- pide cada pieza por separado al CLI porque PLAUD puede tener unas y no
-- otras, así que una llamada con el resumen todavía no generado borraba el que
-- se había importado antes.
--
-- ## La corrección
--
-- Cada pieza se actualiza **solo si llega**. Un nulo significa «no traigo
-- esto», no «borra esto». Para borrar a propósito están las operaciones
-- explícitas, no un efecto colateral de una importación.
--
-- Lo mismo con las intervenciones y los bloques: una lista vacía ya no vacía
-- lo guardado. Rehacerlas sigue siendo lo que ocurre cuando llegan, porque
-- media transcripción vieja mezclada con media nueva no sería la transcripción
-- de nada.
begin;

create or replace function public.guardar_contenido_plaud(
  p_notes uuid,
  p_summary text,
  p_transcript text,
  p_outline text,
  p_segments jsonb,
  p_blocks jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.plaud_recording_notes;
begin
  select * into strict n from public.plaud_recording_notes where id = p_notes for update;

  if auth.uid() is not null then
    if not exists(select from public.meetings m where m.id = n.meeting_id and m.teacher_id = auth.uid()) then
      raise exception 'Solo el docente responsable importa contenido de PLAUD.' using errcode = '42501';
    end if;
  end if;

  if jsonb_typeof(coalesce(p_segments, '[]'::jsonb)) is distinct from 'array'
     or jsonb_typeof(coalesce(p_blocks, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'Las intervenciones y los bloques deben llegar como listas.' using errcode = '22023';
  end if;

  -- Cada pieza se conserva si no llega: un nulo dice «no traigo esto».
  insert into acta_private.plaud_recording_content (notes_id, summary_text, transcript_text, outline_text)
  values (p_notes, p_summary, p_transcript, p_outline)
  on conflict (notes_id) do update
  set summary_text = coalesce(excluded.summary_text, acta_private.plaud_recording_content.summary_text),
      transcript_text = coalesce(excluded.transcript_text, acta_private.plaud_recording_content.transcript_text),
      outline_text = coalesce(excluded.outline_text, acta_private.plaud_recording_content.outline_text);

  -- Las intervenciones se rehacen **solo si vienen**. Una lista vacía ya no
  -- borra lo guardado: eso convertía una importación parcial en una pérdida.
  if jsonb_array_length(coalesce(p_segments, '[]'::jsonb)) > 0 then
    delete from acta_private.plaud_transcript_segments where notes_id = p_notes;
    insert into acta_private.plaud_transcript_segments
      (notes_id, ordinal, start_seconds, end_seconds, speaker_label, text)
    select p_notes,
           (s->>'ordinal')::int,
           (s->>'start_seconds')::double precision,
           (s->>'end_seconds')::double precision,
           s->>'speaker_label',
           s->>'text'
    from jsonb_array_elements(p_segments) as s;
  end if;

  if jsonb_array_length(coalesce(p_blocks, '[]'::jsonb)) > 0 then
    delete from acta_private.plaud_outline_blocks where notes_id = p_notes;
    insert into acta_private.plaud_outline_blocks (notes_id, ordinal, start_seconds, end_seconds, title)
    select p_notes,
           (b->>'ordinal')::int,
           (b->>'start_seconds')::double precision,
           (b->>'end_seconds')::double precision,
           b->>'title'
    from jsonb_array_elements(p_blocks) as b;
  end if;

  -- Los recuentos se recalculan de lo que hay, no de lo que llegó.
  update public.plaud_recording_notes
  set segment_count = (select count(*) from acta_private.plaud_transcript_segments where notes_id = p_notes),
      speaker_count = (select count(distinct speaker_label) from acta_private.plaud_transcript_segments where notes_id = p_notes),
      outline_count = (select count(*) from acta_private.plaud_outline_blocks where notes_id = p_notes)
  where id = p_notes;
end $$;

revoke all on function public.guardar_contenido_plaud(uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_contenido_plaud(uuid, text, text, text, jsonb, jsonb) to service_role;

commit;
