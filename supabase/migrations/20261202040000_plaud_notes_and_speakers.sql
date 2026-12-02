-- El contenido que PLAUD ya tiene hecho, dentro de ACTA PRO.
--
-- ## Por qué hace falta
--
-- La diarización de Deepgram falló del todo en la reunión del 30 de noviembre:
-- cinco intervenciones y dos voces para 134 minutos con nueve personas, con
-- una sola voz acumulando toda la reunión. Atribuir nada con eso sería
-- inventar.
--
-- PLAUD, sobre la misma grabación y sin ninguna llamada nueva, tiene hecho lo
-- que faltaba: 1396 intervenciones con marcas de tiempo, diez voces
-- diferenciadas, 24 bloques temáticos y un resumen con 12 secciones. Esto le da
-- un sitio donde vivir.
--
-- ## Dos decisiones que conviene entender
--
-- **No se toca `transcript_segments`.** Es la evidencia original de Deepgram y
-- su propia documentación la declara inmutable. Añadirle una columna de origen
-- habría mezclado las dos fuentes en todas las consultas que ya existen, y la
-- primera consecuencia sería que el generador de actas recibiera las dos a la
-- vez sin saber distinguirlas. Las de PLAUD van aparte y cada fuente conserva
-- su procedencia.
--
-- **El contenido va al esquema privado.** La transcripción literal y el resumen
-- de esta reunión contienen diagnósticos médicos de menores con nombre y
-- apellido. `transcript_segments` lo puede leer cualquier perfil de la
-- institución a través de `can_access_meeting`; guardar ahí esta conversación
-- habría ampliado el acceso a datos de salud. Así que el texto vive en
-- `acta_private`, que PostgREST no expone, y se lee por funciones que
-- comprueban autorización y **auditan cada consulta**.
--
-- En `public` queda solo lo que no es sensible: títulos, duraciones, recuentos
-- y huellas. Con eso la pantalla puede decir «hay un resumen importado, 1396
-- intervenciones, diez voces» sin enseñar una sola palabra del contenido.
begin;

-- ---------------------------------------------------------------------------
-- 1. Metadatos: lo que no es sensible
-- ---------------------------------------------------------------------------
create table public.plaud_recording_notes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  /** El docente dueño de la cuenta de PLAUD de la que salió esto. */
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  plaud_file_id text not null check (plaud_file_id ~ '^f_[a-f0-9]{32}$'),
  /** La captura de ACTA PRO que tiene el audio, para atar la evidencia. */
  capture_session_id uuid references public.capture_sessions (id) on delete set null,

  recording_title text,
  recorded_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds > 0),
  device_serial text,

  /** Recuentos: permiten enseñar el alcance sin enseñar el contenido. */
  segment_count integer not null default 0 check (segment_count >= 0),
  speaker_count integer not null default 0 check (speaker_count >= 0),
  outline_count integer not null default 0 check (outline_count >= 0),
  summary_section_count integer not null default 0 check (summary_section_count >= 0),
  summary_task_count integer not null default 0 check (summary_task_count >= 0),

  /** Huellas de integridad de cada pieza, tal como llegó del CLI. */
  summary_sha256 text check (summary_sha256 is null or summary_sha256 ~ '^[a-f0-9]{64}$'),
  transcript_sha256 text check (transcript_sha256 is null or transcript_sha256 ~ '^[a-f0-9]{64}$'),
  outline_sha256 text check (outline_sha256 is null or outline_sha256 ~ '^[a-f0-9]{64}$'),
  /** Huella del audio con el que se corresponde, copiada de la captura. */
  audio_sha256 text check (audio_sha256 is null or audio_sha256 ~ '^[a-f0-9]{64}$'),

  imported_by uuid not null references public.profiles (id),
  imported_at timestamptz not null default now(),

  -- **Idempotencia.** Una grabación se importa una vez por reunión. Reimportar
  -- actualiza en lugar de duplicar.
  unique (meeting_id, plaud_file_id)
);

create index plaud_notes_reunion_idx on public.plaud_recording_notes (meeting_id);
create index plaud_notes_docente_idx on public.plaud_recording_notes (teacher_id);

alter table public.plaud_recording_notes enable row level security;

-- Los metadatos los ve la institución: no hay nada sensible en un recuento.
create policy plaud_notes_read on public.plaud_recording_notes for select using (
  institution_id = (select institution_id from public.profiles where id = auth.uid())
);

revoke all on public.plaud_recording_notes from public, anon, authenticated;
grant select on public.plaud_recording_notes to authenticated;
grant select, insert, update on public.plaud_recording_notes to service_role;

-- ---------------------------------------------------------------------------
-- 2. El contenido: fuera del alcance de la API de datos
-- ---------------------------------------------------------------------------
create table acta_private.plaud_recording_content (
  notes_id uuid primary key references public.plaud_recording_notes (id) on delete cascade,
  /** El resumen tal como lo entrega PLAUD, literal. */
  summary_text text,
  /** La transcripción pulida completa, literal. */
  transcript_text text,
  /** El esquema temático, literal. */
  outline_text text,
  created_at timestamptz not null default now()
);

-- Las intervenciones, ya separadas, para poder buscarlas y filtrarlas sin
-- volver a analizar 140 000 caracteres en cada consulta.
create table acta_private.plaud_transcript_segments (
  id uuid primary key default gen_random_uuid(),
  notes_id uuid not null references public.plaud_recording_notes (id) on delete cascade,
  /** Posición en la grabación, empezando en 1. */
  ordinal integer not null check (ordinal > 0),
  start_seconds double precision not null check (start_seconds >= 0),
  end_seconds double precision not null,
  /**
   * La etiqueta de voz tal como PLAUD la escribe: «Interlocutor 3».
   *
   * Se conserva literal. Renumerarla rompería la correspondencia que la
   * persona establece en la pantalla de hablantes.
   */
  speaker_label text not null,
  text text not null,
  unique (notes_id, ordinal),
  check (end_seconds >= start_seconds)
);

create index plaud_segmentos_orden_idx on acta_private.plaud_transcript_segments (notes_id, ordinal);
create index plaud_segmentos_voz_idx on acta_private.plaud_transcript_segments (notes_id, speaker_label);

-- Los bloques temáticos del esquema. Separados porque la pantalla los usa para
-- navegar 134 minutos sin leerlos todos.
create table acta_private.plaud_outline_blocks (
  id uuid primary key default gen_random_uuid(),
  notes_id uuid not null references public.plaud_recording_notes (id) on delete cascade,
  ordinal integer not null check (ordinal > 0),
  start_seconds double precision not null check (start_seconds >= 0),
  end_seconds double precision not null,
  title text not null,
  unique (notes_id, ordinal),
  check (end_seconds >= start_seconds)
);

-- ---------------------------------------------------------------------------
-- 3. Lectura autorizada y auditada
-- ---------------------------------------------------------------------------
/**
 * Comprueba que quien pregunta puede ver el contenido de esta importación.
 *
 * Es el docente responsable de la reunión, no cualquier perfil del centro: la
 * transcripción literal contiene la conversación sobre la salud de menores.
 */
create function acta_private.puede_ver_plaud(p_notes uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select from public.plaud_recording_notes n
    join public.meetings m on m.id = n.meeting_id
    where n.id = p_notes
      and auth.uid() is not null
      and m.teacher_id = auth.uid()
      and m.institution_id = (select institution_id from public.profiles where id = auth.uid()))
$$;
revoke all on function acta_private.puede_ver_plaud(uuid) from public, anon;
grant execute on function acta_private.puede_ver_plaud(uuid) to authenticated, service_role;

/**
 * Deja constancia de un acceso a contenido confidencial, sin inundar el
 * historial.
 *
 * La pantalla de hablantes pagina 1396 intervenciones, de modo que anotar cada
 * petición llenaría la auditoría de ruido y haría ilegible lo que importa. Se
 * anota una vez por persona, reunión y tipo de acceso cada cuarto de hora, que
 * es suficiente para reconstruir quién consultó qué y cuándo.
 */
create function acta_private.auditar_acceso_plaud(p_notes uuid, p_accion text) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.plaud_recording_notes; reciente boolean;
begin
  select * into strict n from public.plaud_recording_notes where id = p_notes;

  select exists(
    select from public.audit_logs
    where meeting_id = n.meeting_id and actor_id = auth.uid() and action = p_accion::text
      and created_at > now() - interval '15 minutes'
  ) into reciente;

  if reciente then return; end if;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (n.institution_id, auth.uid(), n.meeting_id, p_accion,
    jsonb_build_object('plaud_file_id', n.plaud_file_id, 'notes_id', p_notes));
end $$;
revoke all on function acta_private.auditar_acceso_plaud(uuid, text) from public, anon, authenticated;

/** El resumen de PLAUD. Autorizado y auditado. */
create function public.leer_resumen_plaud(p_meeting uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare objetivo uuid; texto text;
begin
  select id into objetivo from public.plaud_recording_notes
  where meeting_id = p_meeting order by imported_at desc limit 1;
  if objetivo is null then
    raise exception 'Esta reunión no tiene resumen de PLAUD importado.' using errcode = '23514';
  end if;
  if not acta_private.puede_ver_plaud(objetivo) then
    raise exception 'No autorizado para consultar el contenido de PLAUD.' using errcode = '42501';
  end if;

  perform acta_private.auditar_acceso_plaud(objetivo, 'plaud.summary_read');
  select summary_text into texto from acta_private.plaud_recording_content where notes_id = objetivo;
  return texto;
end $$;
revoke all on function public.leer_resumen_plaud(uuid) from public, anon;
grant execute on function public.leer_resumen_plaud(uuid) to authenticated;

/**
 * Las intervenciones de PLAUD, paginadas y con búsqueda.
 *
 * `p_buscar` filtra por texto y `p_interlocutor` por voz. Se devuelve el total
 * en cada fila para que la pantalla pueda paginar sin una segunda consulta.
 */
create function public.leer_intervenciones_plaud(
  p_meeting uuid,
  p_buscar text default null,
  p_interlocutor text default null,
  p_limite integer default 100,
  p_desplazamiento integer default 0
) returns table (
  ordinal integer,
  start_seconds double precision,
  end_seconds double precision,
  speaker_label text,
  text text,
  total bigint
)
language plpgsql security definer set search_path = '' as $$
declare objetivo uuid;
begin
  select id into objetivo from public.plaud_recording_notes
  where meeting_id = p_meeting order by imported_at desc limit 1;
  if objetivo is null then
    raise exception 'Esta reunión no tiene transcripción de PLAUD importada.' using errcode = '23514';
  end if;
  if not acta_private.puede_ver_plaud(objetivo) then
    raise exception 'No autorizado para consultar el contenido de PLAUD.' using errcode = '42501';
  end if;

  perform acta_private.auditar_acceso_plaud(objetivo, 'plaud.transcript_read');

  return query
  with filtradas as (
    select s.*
    from acta_private.plaud_transcript_segments s
    where s.notes_id = objetivo
      and (p_interlocutor is null or s.speaker_label = p_interlocutor)
      and (p_buscar is null or btrim(p_buscar) = '' or s.text ilike '%' || btrim(p_buscar) || '%')
  )
  select f.ordinal, f.start_seconds, f.end_seconds, f.speaker_label, f.text,
         (select count(*) from filtradas)
  from filtradas f
  order by f.ordinal
  limit greatest(1, least(coalesce(p_limite, 100), 500))
  offset greatest(0, coalesce(p_desplazamiento, 0));
end $$;
revoke all on function public.leer_intervenciones_plaud(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.leer_intervenciones_plaud(uuid, text, text, integer, integer) to authenticated;

/** Los bloques temáticos, para navegar la grabación. */
create function public.leer_esquema_plaud(p_meeting uuid)
returns table (ordinal integer, start_seconds double precision, end_seconds double precision, title text)
language plpgsql security definer set search_path = '' as $$
declare objetivo uuid;
begin
  select id into objetivo from public.plaud_recording_notes
  where meeting_id = p_meeting order by imported_at desc limit 1;
  if objetivo is null then
    raise exception 'Esta reunión no tiene esquema de PLAUD importado.' using errcode = '23514';
  end if;
  if not acta_private.puede_ver_plaud(objetivo) then
    raise exception 'No autorizado para consultar el contenido de PLAUD.' using errcode = '42501';
  end if;

  perform acta_private.auditar_acceso_plaud(objetivo, 'plaud.outline_read');

  return query
  select b.ordinal, b.start_seconds, b.end_seconds, b.title
  from acta_private.plaud_outline_blocks b
  where b.notes_id = objetivo
  order by b.ordinal;
end $$;
revoke all on function public.leer_esquema_plaud(uuid) from public, anon;
grant execute on function public.leer_esquema_plaud(uuid) to authenticated;

/** Las voces que PLAUD distinguió, con cuántas veces habló cada una. */
create function public.leer_voces_plaud(p_meeting uuid)
returns table (speaker_label text, intervenciones bigint, primeros_segundos double precision)
language plpgsql security definer set search_path = '' as $$
declare objetivo uuid;
begin
  select id into objetivo from public.plaud_recording_notes
  where meeting_id = p_meeting order by imported_at desc limit 1;
  if objetivo is null then
    raise exception 'Esta reunión no tiene transcripción de PLAUD importada.' using errcode = '23514';
  end if;
  if not acta_private.puede_ver_plaud(objetivo) then
    raise exception 'No autorizado para consultar el contenido de PLAUD.' using errcode = '42501';
  end if;

  return query
  select s.speaker_label, count(*), min(s.start_seconds)
  from acta_private.plaud_transcript_segments s
  where s.notes_id = objetivo
  group by s.speaker_label
  order by min(s.start_seconds);
end $$;
revoke all on function public.leer_voces_plaud(uuid) from public, anon;
grant execute on function public.leer_voces_plaud(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Correspondencia de voces con participantes
-- ---------------------------------------------------------------------------
--
-- PLAUD distinguió **diez** voces y hay **nueve** participantes registrados.
-- Esa diferencia es un dato, no un error que haya que cuadrar: puede haber
-- entrado alguien, o el aparato puede haber partido una misma voz en dos. Por
-- eso la correspondencia es manual y admite explícitamente «no identificado».
create table public.plaud_speaker_map (
  id uuid primary key default gen_random_uuid(),
  notes_id uuid not null references public.plaud_recording_notes (id) on delete cascade,
  speaker_label text not null,
  /** Nulo = «Hablante no identificado». Es una respuesta válida, no un hueco. */
  participant_id uuid references public.meeting_participants (id) on delete set null,
  /** Quién estableció la correspondencia y cuándo. No la decide el sistema. */
  confirmed_by uuid not null references public.profiles (id),
  confirmed_at timestamptz not null default now(),
  unique (notes_id, speaker_label)
);

create index plaud_voces_notas_idx on public.plaud_speaker_map (notes_id);

alter table public.plaud_speaker_map enable row level security;

-- La correspondencia no es sensible: dice qué voz es quién, no qué dijo.
create policy plaud_speaker_map_read on public.plaud_speaker_map for select using (
  exists (
    select from public.plaud_recording_notes n
    where n.id = plaud_speaker_map.notes_id
      and n.institution_id = (select institution_id from public.profiles where id = auth.uid())
  )
);

revoke all on public.plaud_speaker_map from public, anon, authenticated;
grant select on public.plaud_speaker_map to authenticated;
grant select, insert, update, delete on public.plaud_speaker_map to service_role;

/**
 * Establece la correspondencia de una voz con un participante.
 *
 * Idempotente por voz: repetir la llamada corrige la asignación en lugar de
 * acumular filas. `p_participant` nulo deja la voz como no identificada, que
 * es una respuesta legítima cuando no hay evidencia suficiente.
 */
create function public.asignar_voz_plaud(p_meeting uuid, p_speaker text, p_participant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare objetivo uuid; m public.meetings;
begin
  select n.id into objetivo from public.plaud_recording_notes n
  where n.meeting_id = p_meeting order by n.imported_at desc limit 1;
  if objetivo is null then
    raise exception 'Esta reunión no tiene transcripción de PLAUD importada.' using errcode = '23514';
  end if;

  select * into strict m from public.meetings where id = p_meeting;
  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'Solo el docente responsable asigna las voces.' using errcode = '42501';
  end if;
  if m.status in ('signed', 'sent') then
    raise exception 'La reunión está cerrada.' using errcode = '23514';
  end if;

  if not exists(select from acta_private.plaud_transcript_segments
                where notes_id = objetivo and speaker_label = p_speaker) then
    raise exception 'Esa voz no existe en la transcripción importada.' using errcode = '23514';
  end if;

  -- El participante, si se indica, tiene que ser de esta reunión. Asignar una
  -- voz a alguien de otra reunión falsearía la atribución.
  if p_participant is not null and not exists(
      select from public.meeting_participants where id = p_participant and meeting_id = p_meeting) then
    raise exception 'Ese participante no es de esta reunión.' using errcode = '23514';
  end if;

  insert into public.plaud_speaker_map (notes_id, speaker_label, participant_id, confirmed_by)
  values (objetivo, p_speaker, p_participant, auth.uid())
  on conflict (notes_id, speaker_label) do update
  set participant_id = excluded.participant_id,
      confirmed_by = excluded.confirmed_by,
      confirmed_at = now();

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), p_meeting, 'plaud.speaker_assigned',
    jsonb_build_object('speaker_label', p_speaker, 'participant_id', p_participant,
                       'identificado', p_participant is not null));
end $$;
revoke all on function public.asignar_voz_plaud(uuid, text, uuid) from public, anon;
grant execute on function public.asignar_voz_plaud(uuid, text, uuid) to authenticated;

commit;
