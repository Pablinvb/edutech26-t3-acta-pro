-- Tres orígenes legítimos para un acta, y protección de la agenda sensible.
--
-- ## El problema que resuelve
--
-- Hasta ahora toda acta nacía del generador de IA: `minutes.generator` solo
-- admitía `anthropic` o `demo`. Cuando la diarización falla —y falló: Deepgram
-- devolvió una sola voz para 134 minutos y nueve personas— no había ninguna
-- vía legítima para redactar el acta aparte. La única salida era pagar un
-- borrador que se descarta y luego sustituir su contenido, lo que además deja
-- el expediente diciendo que la escribió una IA.
--
-- Eso es lo que se arregla: el acta declara **de dónde salió su texto**, y las
-- tres procedencias son igual de válidas.
--
--   transcripcion_ia   el borrador que propone el modelo desde la transcripción
--   resumen_plaud      elaborada a partir del resumen que entrega PLAUD
--   redaccion_humana   redactada por la persona responsable
--
-- No es una etiqueta decorativa. Un acta redactada a mano presentada como
-- generada por IA, o al revés, falsea quién responde de su contenido.
--
-- ## La agenda
--
-- La agenda de esta reunión contiene información médica identificable de un
-- estudiante, y se imprime en el PDF que circula por la institución. Ocultarla
-- en la pantalla no sirve de nada mientras siga en un campo que cualquier
-- perfil del centro puede leer.
--
-- Así que el original **se traslada**, no se borra: pasa a una tabla del
-- esquema privado, que PostgREST no expone, y en su lugar queda una
-- descripción general que es la que circula. El traslado queda auditado con la
-- huella del texto original, de modo que se puede demostrar que nada se perdió
-- ni se cambió por el camino.
begin;

-- ---------------------------------------------------------------------------
-- 1. Las tres procedencias
-- ---------------------------------------------------------------------------
do $$
declare nombre text;
begin
  select con.conname into nombre
  from pg_constraint con
  join pg_class cl on cl.oid = con.conrelid
  join pg_namespace ns on ns.oid = cl.relnamespace
  where ns.nspname = 'public' and cl.relname = 'minutes' and con.contype = 'c'
    and pg_get_constraintdef(con.oid) like '%anthropic%demo%';
  if nombre is null then
    raise exception 'No se encontró la restricción de generador de minutes.';
  end if;
  execute format('alter table public.minutes drop constraint %I', nombre);
end $$;

-- `anthropic` y `demo` se conservan: las actas existentes no se reescriben.
alter table public.minutes add constraint minutes_generator_check check (
  generator in ('anthropic', 'demo', 'resumen_plaud', 'redaccion_humana')
);

-- ---------------------------------------------------------------------------
-- 2. Procedencia del texto del acta
-- ---------------------------------------------------------------------------
--
-- En tabla aparte y no en columnas de `minutes` por una razón concreta: el
-- texto de origen —el resumen de PLAUD pegado— puede contener los mismos datos
-- sensibles que el acta depura, y así tiene su propia política de acceso en
-- lugar de heredar la de la fila del acta.
create table public.minutes_provenance (
  minutes_id uuid primary key references public.minutes (id) on delete cascade,
  /** De dónde salió el texto. Redundante con `minutes.generator` a propósito:
      aquí vive el detalle, allí el dato que el PDF necesita de un vistazo. */
  source_kind text not null check (
    source_kind in ('transcripcion_ia', 'resumen_plaud', 'redaccion_humana')
  ),
  /** La captura de la que proviene el audio, cuando hay audio. */
  source_capture_session_id uuid references public.capture_sessions (id) on delete set null,
  /** El archivo en la cuenta de PLAUD, para poder volver al original. */
  source_plaud_file_id text,
  /** Huella del audio tal como se guardó. Ata el acta a su evidencia. */
  source_audio_sha256 text check (source_audio_sha256 is null or source_audio_sha256 ~ '^[a-f0-9]{64}$'),
  /** El texto de partida, conservado literal. Es evidencia, no borrador. */
  source_text text,
  /** Huella del texto de partida: permite demostrar que no se alteró después. */
  source_text_sha256 text check (source_text_sha256 is null or source_text_sha256 ~ '^[a-f0-9]{64}$'),
  /** Quién incorporó el contenido y cuándo. */
  authored_by uuid not null references public.profiles (id),
  authored_at timestamptz not null default now(),
  /** Si una persona lo revisó después de incorporarlo. */
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  -- Un acta de IA no necesita texto de partida; una de resumen de PLAUD sí,
  -- porque sin él no se puede comprobar de dónde salió lo que dice.
  constraint provenance_resumen_con_texto check (
    source_kind <> 'resumen_plaud' or source_text is not null
  )
);

create index minutes_provenance_captura_idx on public.minutes_provenance (source_capture_session_id);

alter table public.minutes_provenance enable row level security;

-- Se lee la procedencia de las actas de la propia institución, por el mismo
-- camino que el resto del expediente: acta → reunión → institución del perfil.
create policy minutes_provenance_read on public.minutes_provenance for select using (
  exists (
    select
    from public.minutes a
    join public.meetings m on m.id = a.meeting_id
    where a.id = minutes_provenance.minutes_id
      and m.institution_id = (select institution_id from public.profiles where id = auth.uid())
  )
);

revoke all on public.minutes_provenance from public, anon, authenticated;
grant select on public.minutes_provenance to authenticated;
grant select, insert, update on public.minutes_provenance to service_role;

-- Sin DELETE, tampoco para el rol de servicio: una procedencia que desaparece
-- deja un acta cuyo origen ya no se puede comprobar.

-- La procedencia de un acta sellada es inmutable, igual que el acta.
create function acta_private.protect_provenance() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and acta_private.minutes_sellada(old.minutes_id) then
    -- Se admite **solo** anotar la revisión humana, que es un hecho posterior
    -- legítimo. Todo lo demás queda fijo.
    if (to_jsonb(new) - 'reviewed_by' - 'reviewed_at')
       is distinct from (to_jsonb(old) - 'reviewed_by' - 'reviewed_at') then
      raise exception 'La procedencia de un acta sellada es inmutable.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function acta_private.protect_provenance() from public, anon, authenticated;

create trigger protect_provenance
before update on public.minutes_provenance
for each row execute function acta_private.protect_provenance();

-- ---------------------------------------------------------------------------
-- 3. Agenda sensible: trasladada, no borrada
-- ---------------------------------------------------------------------------
alter table public.meetings
  add column agenda_restricted boolean not null default false;

-- Vive en `acta_private`, que PostgREST no expone: ningún perfil puede
-- alcanzarla por la API de datos, ni con `select *`.
create table acta_private.meeting_agenda_restricted (
  meeting_id uuid primary key references public.meetings (id) on delete cascade,
  agenda_original text not null,
  agenda_sha256 text not null,
  moved_by uuid not null references public.profiles (id),
  moved_at timestamptz not null default now()
);

/**
 * Traslada la agenda sensible y deja circulando una descripción general.
 *
 * Lo que **no** hace, y es el punto: no borra nada. El texto original queda
 * guardado literal, con su huella, y la auditoría registra el traslado. Quien
 * tenga que consultarlo lo consulta; quien reciba el PDF lee la descripción.
 */
create function public.restringir_agenda(p_meeting uuid, p_agenda_publica text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; huella text;
begin
  select * into strict m from public.meetings where id = p_meeting for update;

  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'Solo el docente responsable puede restringir la agenda.' using errcode = '42501';
  end if;
  if m.status in ('signed', 'sent') then
    raise exception 'La reunión está cerrada: use el proceso de rectificación.' using errcode = '23514';
  end if;
  if m.agenda is null or length(btrim(m.agenda)) = 0 then
    raise exception 'Esta reunión no tiene agenda que restringir.' using errcode = '23514';
  end if;
  if length(btrim(coalesce(p_agenda_publica, ''))) not between 10 and 2400 then
    raise exception 'La descripción general de la agenda es obligatoria.' using errcode = '22023';
  end if;
  if m.agenda_restricted then
    -- Idempotente: si ya está restringida, no se vuelve a trasladar ni se
    -- sobrescribe el original con la descripción pública.
    return;
  end if;

  -- `sha256` vive en `pg_catalog`, así que resuelve con `search_path` vacío.
  -- `extensions.digest` dependería de dónde quedó instalado pgcrypto.
  huella := encode(sha256(convert_to(m.agenda, 'UTF8')), 'hex');

  insert into acta_private.meeting_agenda_restricted (meeting_id, agenda_original, agenda_sha256, moved_by)
  values (p_meeting, m.agenda, huella, auth.uid());

  update public.meetings
  set agenda = btrim(p_agenda_publica), agenda_restricted = true
  where id = p_meeting;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), p_meeting, 'meeting.agenda_restricted',
    jsonb_build_object(
      'agenda_sha256', huella,
      'caracteres_originales', length(m.agenda),
      'motivo', 'contiene datos personales o de salud identificables'));
end $$;
revoke all on function public.restringir_agenda(uuid, text) from public, anon;
grant execute on function public.restringir_agenda(uuid, text) to authenticated;

/**
 * Lee la agenda original restringida.
 *
 * Cada consulta queda auditada: un acceso a datos de salud que no deja rastro
 * no es un acceso controlado.
 */
create function public.leer_agenda_restringida(p_meeting uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; texto text;
begin
  select * into strict m from public.meetings where id = p_meeting;

  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'No autorizado para consultar la agenda restringida.' using errcode = '42501';
  end if;

  select agenda_original into texto from acta_private.meeting_agenda_restricted where meeting_id = p_meeting;
  if texto is null then
    raise exception 'Esta reunión no tiene agenda restringida.' using errcode = '23514';
  end if;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), p_meeting, 'meeting.agenda_restricted_read', '{}'::jsonb);

  return texto;
end $$;
revoke all on function public.leer_agenda_restringida(uuid) from public, anon;
grant execute on function public.leer_agenda_restringida(uuid) to authenticated;

commit;
