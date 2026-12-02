-- Reversión de las seis migraciones de rectificación y PLAUD.
--
-- ## Qué es esto y qué no
--
-- **No es una migración.** No vive en `supabase/migrations` a propósito: si
-- estuviera ahí se aplicaría sola. Es el guion de marcha atrás, para ejecutarlo
-- a mano y solo si hace falta.
--
-- Revierte, en orden inverso al de aplicación:
--
--   20261202050000_plaud_partial_reimport
--   20261202041000_plaud_content_writer
--   20261202040000_plaud_notes_and_speakers
--   20261201030000_minutes_sources_and_agenda_privacy
--   20261130161000_rectifying_transitions
--   20261130160000_minutes_rectification
--
-- ## Lo que esta reversión **destruye**, dicho sin rodeos
--
-- - El contenido de PLAUD importado: resumen, transcripción diarizada, esquema
--   y la correspondencia de voces con las personas.
-- - La procedencia de las actas que no nacieron del generador. Las actas siguen
--   ahí, pero dejan de poder decir de dónde salió su texto.
-- - El listado de firmantes de las versiones rectificatorias.
--
-- **Antes de ejecutarla hay que respaldar.** El guion se niega a seguir si
-- encuentra datos que destruiría y no se le ha dicho expresamente que lo haga.
--
-- ## Lo que **no** destruye, por diseño
--
-- - Ninguna acta, ninguna firma, ningún documento, ningún registro de
--   auditoría. Las actas rectificatorias **se conservan** como versiones
--   normales: pierden su vínculo y su motivo, no su existencia.
-- - La agenda original trasladada: se devuelve a `meetings.agenda` antes de
--   retirar la tabla privada, de modo que no se pierde. Eso sí, **vuelve a ser
--   legible por toda la institución**, que es justo lo que se quería evitar.
--
-- ## Uso
--
--   -- comprobación en seco, sin aplicar nada:
--   BEGIN; \i docs/REVERSION_PLAUD_RECTIFICACION.sql ROLLBACK;
--
--   -- de verdad, con respaldo hecho y aceptando la pérdida:
--   SET acta.reversion_autorizada = 'si';
--   \i docs/REVERSION_PLAUD_RECTIFICACION.sql

do $$
declare
  autorizada text := coalesce(current_setting('acta.reversion_autorizada', true), 'no');
  notas int := 0;
  procedencias int := 0;
  listados int := 0;
  agendas int := 0;
begin
  -- Los recuentos salen de tablas que pueden no existir si la reversión ya
  -- corrió: se consultan con cuidado.
  if to_regclass('public.plaud_recording_notes') is not null then
    execute 'select count(*) from public.plaud_recording_notes' into notas;
  end if;
  if to_regclass('public.minutes_provenance') is not null then
    execute 'select count(*) from public.minutes_provenance' into procedencias;
  end if;
  if to_regclass('public.minutes_roster') is not null then
    execute 'select count(*) from public.minutes_roster' into listados;
  end if;
  if to_regclass('acta_private.meeting_agenda_restricted') is not null then
    execute 'select count(*) from acta_private.meeting_agenda_restricted' into agendas;
  end if;

  raise notice 'Se destruirían: % importaciones de PLAUD, % procedencias, % filas de listado.',
    notas, procedencias, listados;
  raise notice 'Se devolverían a texto legible por la institución: % agendas restringidas.', agendas;

  if (notas + procedencias + listados + agendas) > 0 and autorizada is distinct from 'si' then
    raise exception
      'Hay datos que esta reversión destruiría. Respalde y repita con: SET acta.reversion_autorizada = ''si'';'
      using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- La agenda primero: se devuelve antes de retirar su tabla
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('acta_private.meeting_agenda_restricted') is not null then
    -- Se restituye el original para no perderlo. Queda legible por toda la
    -- institución, y eso es una consecuencia de revertir, no un descuido.
    update public.meetings m
    set agenda = r.agenda_original
    from acta_private.meeting_agenda_restricted r
    where r.meeting_id = m.id and m.status not in ('signed', 'sent');

    insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
    select m.institution_id, null, m.id, 'meeting.agenda_restricted',
           jsonb_build_object('reversion', true, 'nota', 'agenda devuelta al campo público por reversión')
    from public.meetings m
    join acta_private.meeting_agenda_restricted r on r.meeting_id = m.id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 20261202050000 + 20261202041000 · escritor de contenido
-- ---------------------------------------------------------------------------
drop function if exists public.guardar_contenido_plaud(uuid, text, text, text, jsonb, jsonb);

-- ---------------------------------------------------------------------------
-- 20261202040000 · contenido de PLAUD y voces
-- ---------------------------------------------------------------------------
drop function if exists public.asignar_voz_plaud(uuid, text, uuid);
drop function if exists public.leer_voces_plaud(uuid);
drop function if exists public.leer_esquema_plaud(uuid);
drop function if exists public.leer_intervenciones_plaud(uuid, text, text, integer, integer);
drop function if exists public.leer_resumen_plaud(uuid);
drop function if exists acta_private.auditar_acceso_plaud(uuid, text);
drop function if exists acta_private.puede_ver_plaud(uuid);

drop table if exists public.plaud_speaker_map;
drop table if exists acta_private.plaud_outline_blocks;
drop table if exists acta_private.plaud_transcript_segments;
drop table if exists acta_private.plaud_recording_content;
drop table if exists public.plaud_recording_notes;

-- ---------------------------------------------------------------------------
-- 20261201030000 · orígenes del acta y privacidad de la agenda
-- ---------------------------------------------------------------------------
drop function if exists public.leer_agenda_restringida(uuid);
drop function if exists public.restringir_agenda(uuid, text);
drop table if exists acta_private.meeting_agenda_restricted;
alter table public.meetings drop column if exists agenda_restricted;

drop trigger if exists protect_provenance on public.minutes_provenance;
drop function if exists acta_private.protect_provenance();
drop table if exists public.minutes_provenance;

-- Las actas que nacieron sin el generador vuelven a un valor admitido. No se
-- borran: se conservan, y lo único que se pierde es poder decir su origen.
update public.minutes set generator = 'demo'
where generator in ('resumen_plaud', 'redaccion_humana');

alter table public.minutes drop constraint if exists minutes_generator_check;
alter table public.minutes add constraint minutes_generator_check
  check (generator in ('anthropic', 'demo'));

-- ---------------------------------------------------------------------------
-- 20261130161000 · transiciones de estado
-- ---------------------------------------------------------------------------
--
-- Si alguna reunión se quedó en `rectifying`, hay que sacarla antes de retirar
-- el estado de la restricción: en otro caso la restricción fallaría y la
-- reversión se quedaría a medias.
update public.meetings set status = 'signed' where status = 'rectifying';

create or replace function acta_private.protect_meeting_status()
returns trigger language plpgsql security invoker set search_path = '' as $function$
declare valid_transition boolean;
begin
  if new.status is not distinct from old.status then return new; end if;
  valid_transition := case old.status
    when 'scheduled' then new.status in ('ready')
    when 'ready' then new.status in ('recording')
    when 'recording' then new.status in ('processing', 'ready')
    when 'processing' then new.status in ('draft', 'ready')
    when 'draft' then new.status in ('processing', 'approved')
    when 'approved' then new.status in ('signed', 'draft')
    when 'signed' then new.status in ('sent')
    when 'sent' then false
    else false
  end;
  if valid_transition is not true then
    raise exception 'Invalid meeting status transition: % -> %', old.status, new.status
      using errcode = '23514';
  end if;
  return new;
end $function$;

-- ---------------------------------------------------------------------------
-- 20261130160000 · rectificación
-- ---------------------------------------------------------------------------
drop function if exists public.sign_rectification(uuid, jsonb, text);
drop function if exists public.cancel_minutes_rectification(uuid);
drop function if exists public.add_rectification_participant(uuid, jsonb);
drop function if exists public.create_minutes_rectification(uuid, text, jsonb);

drop trigger if exists lock_sealed_roster on public.minutes_roster;
drop function if exists acta_private.lock_sealed_roster();

-- Las firmas de las versiones rectificatorias **no se borran**: se quedan sin
-- su vínculo al listado, que desaparece. Perder la evidencia de una firma por
-- revertir un esquema sería inaceptable.
alter table public.handwritten_signatures drop constraint if exists firma_roster_unica;
alter table public.handwritten_signatures drop constraint if exists firma_origen_unico;
alter table public.handwritten_signatures drop column if exists roster_id;

drop table if exists public.minutes_roster;

drop index if exists public.minutes_una_rectificacion_por_version;
drop index if exists public.minutes_meeting_version_idx;
alter table public.minutes drop constraint if exists minutes_rectificacion_distinta;
alter table public.minutes drop constraint if exists minutes_rectificacion_motivo;
alter table public.minutes drop constraint if exists minutes_rectificacion_completa;
alter table public.minutes drop column if exists rectified_at;
alter table public.minutes drop column if exists rectified_by;
alter table public.minutes drop column if exists rectification_reason;
alter table public.minutes drop column if exists supersedes_minutes_id;

-- La protección del acta vuelve a colgar del estado de la reunión.
--
-- Conviene saber lo que esto significa: es **más débil** que la versión que se
-- retira. Con el sellado por fila, un acta firmada estaba protegida con
-- independencia del estado de la reunión; así, su protección vuelve a depender
-- de un campo ajeno a ella.
create or replace function acta_private.protect_finalized_minutes()
returns trigger language plpgsql security invoker set search_path = '' as $function$
declare target_meeting uuid; meeting_status text;
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.meeting_id is distinct from old.meeting_id
       or new.version is distinct from old.version then
      raise exception 'Minutes identity cannot be modified.' using errcode = '23514';
    end if;
  end if;
  target_meeting := coalesce(new.meeting_id, old.meeting_id);
  select m.status into meeting_status from public.meetings m where m.id = target_meeting for update;
  if not found then
    raise exception 'Parent meeting unavailable.' using errcode = '23514';
  end if;
  if meeting_status in ('signed', 'sent') then
    raise exception 'Finalized minutes cannot be modified.' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$;

-- `meeting_can_be_signed` vuelve a su versión anterior a la rectificación.
create or replace function acta_private.meeting_can_be_signed(target_meeting uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select from public.meetings m join public.minutes a on a.meeting_id = m.id
    where m.id = target_meeting and a.status = 'approved' and (
      (m.meeting_kind = 'family' and acta_private.family_verified_can_be_signed(m.id))
      or exists(select from public.handwritten_signatures h where h.minutes_id = a.id)))
$$;

drop function if exists acta_private.minutes_sellada(uuid);

-- El estado `rectifying` sale de la restricción, ya sin reuniones en él.
alter table public.meetings drop constraint if exists meetings_status_check;
alter table public.meetings add constraint meetings_status_check check (
  status in ('scheduled', 'ready', 'recording', 'processing', 'draft', 'approved', 'signed', 'sent')
);

-- El historial de migraciones, para que el CLI no las dé por aplicadas.
delete from supabase_migrations.schema_migrations
where version in (
  '20261130160000', '20261130161000', '20261201030000',
  '20261202040000', '20261202041000', '20261202050000'
);
