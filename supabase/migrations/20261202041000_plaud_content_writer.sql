-- Escritura transaccional del contenido de PLAUD.
--
-- Son tres tablas del esquema privado y hasta 1396 filas de intervenciones. Si
-- se escribieran una a una desde la aplicación, una interrupción a mitad
-- dejaría una transcripción incompleta que la pantalla mostraría como si
-- estuviera entera, y nadie lo notaría. Aquí entra todo o no entra nada.
--
-- Y es **idempotente**: reimportar borra las filas anteriores de esa
-- importación y vuelve a escribirlas, en lugar de acumular duplicados. Lo que
-- no se borra nunca es la fila de metadatos, que conserva quién importó y
-- cuándo.
begin;

create function public.guardar_contenido_plaud(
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

  -- Esta función la invoca el servidor con el rol de servicio, pero la
  -- comprobación se mantiene: si algún día se expusiera a una sesión de
  -- usuario, el dueño de la reunión sigue siendo el único autorizado.
  if auth.uid() is not null then
    if not exists(select from public.meetings m where m.id = n.meeting_id and m.teacher_id = auth.uid()) then
      raise exception 'Solo el docente responsable importa contenido de PLAUD.' using errcode = '42501';
    end if;
  end if;

  if jsonb_typeof(coalesce(p_segments, '[]'::jsonb)) is distinct from 'array'
     or jsonb_typeof(coalesce(p_blocks, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'Las intervenciones y los bloques deben llegar como listas.' using errcode = '22023';
  end if;

  insert into acta_private.plaud_recording_content (notes_id, summary_text, transcript_text, outline_text)
  values (p_notes, p_summary, p_transcript, p_outline)
  on conflict (notes_id) do update
  set summary_text = excluded.summary_text,
      transcript_text = excluded.transcript_text,
      outline_text = excluded.outline_text;

  -- Se rehacen por completo: media transcripción vieja mezclada con media
  -- nueva no sería la transcripción de nada.
  delete from acta_private.plaud_transcript_segments where notes_id = p_notes;
  delete from acta_private.plaud_outline_blocks where notes_id = p_notes;

  insert into acta_private.plaud_transcript_segments
    (notes_id, ordinal, start_seconds, end_seconds, speaker_label, text)
  select p_notes,
         (s->>'ordinal')::int,
         (s->>'start_seconds')::double precision,
         (s->>'end_seconds')::double precision,
         s->>'speaker_label',
         s->>'text'
  from jsonb_array_elements(coalesce(p_segments, '[]'::jsonb)) as s;

  insert into acta_private.plaud_outline_blocks (notes_id, ordinal, start_seconds, end_seconds, title)
  select p_notes,
         (b->>'ordinal')::int,
         (b->>'start_seconds')::double precision,
         (b->>'end_seconds')::double precision,
         b->>'title'
  from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) as b;

  -- Los recuentos se recalculan de lo que **de verdad** entró, no de lo que la
  -- aplicación dijo que iba a entrar. Si una fila se cayera por una
  -- restricción, el recuento lo delataría en lugar de taparlo.
  update public.plaud_recording_notes
  set segment_count = (select count(*) from acta_private.plaud_transcript_segments where notes_id = p_notes),
      speaker_count = (select count(distinct speaker_label) from acta_private.plaud_transcript_segments where notes_id = p_notes),
      outline_count = (select count(*) from acta_private.plaud_outline_blocks where notes_id = p_notes)
  where id = p_notes;
end $$;

revoke all on function public.guardar_contenido_plaud(uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_contenido_plaud(uuid, text, text, text, jsonb, jsonb) to service_role;

commit;
