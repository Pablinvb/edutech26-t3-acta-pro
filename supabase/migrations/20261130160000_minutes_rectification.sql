-- Rectificación y control de versiones de actas firmadas.
--
-- ## El problema que resuelve
--
-- Un acta firmada es inmutable, y debe serlo: cinco personas firmaron un
-- documento con cinco nombres. Pero un órgano directivo necesita poder
-- corregirse, y hasta ahora la única salida era destruir la integridad del
-- acta original o abrir una reunión distinta que rompe la trazabilidad.
--
-- Aquí se añade la figura que faltaba: una **versión rectificada** colgada de
-- la misma reunión, con su propio listado de firmantes y sus propias firmas,
-- mientras la versión original queda intacta y pasa a estar «rectificada».
--
-- ## El cambio delicado, y por qué es más seguro que lo anterior
--
-- Hasta ahora la protección del acta colgaba del **estado de la reunión**:
-- `protect_finalized_minutes` rechazaba cualquier escritura si la reunión
-- estaba en `signed` o `sent`. Eso tenía una consecuencia incómoda: la
-- protección de un acta firmada **dependía de un campo ajeno a ella**, y
-- bastaba mover el estado de la reunión para que se evaporase.
--
-- La protección pasa a colgar del **sellado de la propia fila**: un acta con
-- al menos una firma, o con un PDF definitivo emitido, no admite `UPDATE` ni
-- `DELETE`, **con independencia del estado de la reunión**. Es estrictamente
-- más fuerte para la versión firmada, y es lo que permite abrir una v2 sin
-- dejar la v1 expuesta ni un instante.
--
-- Lo que **no** se toca: `lock_institutional_roster` sigue congelando el
-- listado de la reunión, y `protect_handwritten_evidence` sigue haciendo
-- inmutable cada firma manuscrita registrada. El listado de la rectificación
-- vive en una tabla aparte precisamente para no necesitar levantar ninguno.
begin;

-- ---------------------------------------------------------------------------
-- 1. El estado `rectifying`
-- ---------------------------------------------------------------------------
--
-- Una reunión en rectificación no está «reabierta»: su acta firmada sigue
-- sellada. El estado solo habilita que nazca una versión nueva, y existe para
-- que la interfaz pueda decirlo y la auditoría pueda contarlo.
do $$
declare nombre text;
begin
  select con.conname into nombre
  from pg_constraint con
  join pg_class cl on cl.oid = con.conrelid
  join pg_namespace ns on ns.oid = cl.relnamespace
  where ns.nspname = 'public' and cl.relname = 'meetings' and con.contype = 'c'
    and pg_get_constraintdef(con.oid) like '%scheduled%signed%sent%';
  if nombre is null then
    raise exception 'No se encontró la restricción de estado de meetings.';
  end if;
  execute format('alter table public.meetings drop constraint %I', nombre);
  execute 'alter table public.meetings add constraint meetings_status_check check (status in '
       || '(''scheduled'',''ready'',''recording'',''processing'',''draft'',''approved'','
       || '''signed'',''rectifying'',''sent''))';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Vínculo de rectificación en el acta
-- ---------------------------------------------------------------------------
alter table public.minutes
  add column supersedes_minutes_id uuid references public.minutes (id),
  add column rectification_reason text,
  add column rectified_by uuid references public.profiles (id),
  add column rectified_at timestamptz;

-- O es una rectificación completa, o no lo es: nunca a medias, porque un
-- vínculo sin motivo ni responsable no sirve como registro de nada.
alter table public.minutes add constraint minutes_rectificacion_completa check (
  (supersedes_minutes_id is null) = (rectification_reason is null)
  and (supersedes_minutes_id is null) = (rectified_by is null)
  and (supersedes_minutes_id is null) = (rectified_at is null)
);
alter table public.minutes add constraint minutes_rectificacion_motivo check (
  rectification_reason is null or length(btrim(rectification_reason)) between 10 and 2000
);
-- Un acta no se rectifica a sí misma.
alter table public.minutes add constraint minutes_rectificacion_distinta check (
  supersedes_minutes_id is null or supersedes_minutes_id <> id
);

-- **Idempotencia.** Una versión sellada admite una sola rectificación. Si la
-- operación se repite —doble clic, reintento de red— la función devuelve la
-- que ya existe en lugar de abrir una segunda.
create unique index minutes_una_rectificacion_por_version
  on public.minutes (supersedes_minutes_id)
  where supersedes_minutes_id is not null;

create index minutes_meeting_version_idx on public.minutes (meeting_id, version desc);

-- ---------------------------------------------------------------------------
-- 3. El listado versionado
-- ---------------------------------------------------------------------------
--
-- Independiente de `meeting_participants` a propósito. El listado de la
-- reunión registra **quién estuvo**, y eso es un hecho que no se reescribe.
-- Este registra **quién suscribe esta versión del acta**, que es otra cosa.
--
-- `source_participant_id` nulo distingue a quien no estuvo en la sesión y
-- firma solo la rectificación. Esa distinción llega hasta el PDF: el
-- documento no puede dar a entender que las siete personas estuvieron allí.
create table public.minutes_roster (
  id uuid primary key default gen_random_uuid(),
  minutes_id uuid not null references public.minutes (id) on delete cascade,
  source_participant_id uuid references public.meeting_participants (id) on delete set null,
  display_name text not null,
  participant_type text not null default 'other'
    check (participant_type in ('teacher', 'representative', 'student', 'other')),
  position_title text,
  department text,
  chair boolean not null default false,
  secretary boolean not null default false,
  required_signer boolean not null default false,
  created_at timestamptz not null default now(),
  constraint roster_nombre check (length(btrim(display_name)) between 2 and 160),
  constraint roster_cargo check (position_title is null or length(btrim(position_title)) between 2 and 100),
  unique (minutes_id, display_name)
);

create index minutes_roster_minutes_idx on public.minutes_roster (minutes_id);
-- Lo que la firma consulta: quién falta por firmar en esta versión.
create index minutes_roster_pendientes_idx on public.minutes_roster (minutes_id)
  where required_signer;

-- ---------------------------------------------------------------------------
-- 4. Las firmas, atadas al listado de su versión
-- ---------------------------------------------------------------------------
--
-- Las firmas ya eran por `minutes_id`, de modo que **las de la v1 no se
-- reutilizan en la v2 por construcción**: son filas distintas. Lo único que
-- falta es poder firmar como alguien que no está en `meeting_participants`.
alter table public.handwritten_signatures
  add column roster_id uuid references public.minutes_roster (id) on delete restrict;

alter table public.handwritten_signatures alter column participant_id drop not null;

-- Exactamente un origen. Una firma sin origen no se puede atribuir, y una con
-- dos no se sabe a quién corresponde.
alter table public.handwritten_signatures add constraint firma_origen_unico check (
  (participant_id is null) <> (roster_id is null)
);
alter table public.handwritten_signatures
  add constraint firma_roster_unica unique (minutes_id, roster_id);

-- ---------------------------------------------------------------------------
-- 5. Sellado: la nueva base de la inmutabilidad
-- ---------------------------------------------------------------------------
create function acta_private.minutes_sellada(p_minutes uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.signatures where minutes_id = p_minutes)
      or exists(select from public.handwritten_signatures where minutes_id = p_minutes)
      or exists(select from public.documents where minutes_id = p_minutes and kind = 'final')
$$;
revoke all on function acta_private.minutes_sellada(uuid) from public, anon;
grant execute on function acta_private.minutes_sellada(uuid) to authenticated, service_role;

create or replace function acta_private.protect_finalized_minutes()
returns trigger language plpgsql security invoker set search_path = '' as $function$
declare
  destino uuid;
  estado text;
begin

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.meeting_id is distinct from old.meeting_id
       or new.version is distinct from old.version then
      raise exception 'Minutes identity cannot be modified.' using errcode = '23514';
    end if;
    -- El vínculo de rectificación es parte del registro: una vez puesto, no
    -- se reescribe ni se borra.
    if old.supersedes_minutes_id is not null
       and (new.supersedes_minutes_id is distinct from old.supersedes_minutes_id
            or new.rectified_by is distinct from old.rectified_by
            or new.rectified_at is distinct from old.rectified_at) then
      raise exception 'El vínculo de rectificación es inmutable.' using errcode = '23514';
    end if;
  end if;

  destino := coalesce(new.meeting_id, old.meeting_id);

  select m.status into estado from public.meetings m where m.id = destino for update;
  if not found then
    raise exception 'Parent meeting unavailable.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    -- Una versión nueva nace cuando la reunión sigue su curso, o cuando está
    -- expresamente en rectificación. En `signed` o `sent` no, para que nada
    -- aparezca junto a un acta cerrada sin pasar por la rectificación.
    if estado in ('signed', 'sent') then
      raise exception 'Finalized minutes cannot be modified.' using errcode = '23514';
    end if;
    return new;
  end if;

  -- Aquí está el cambio: para modificar o borrar manda el sellado de **esta**
  -- fila, no el estado de la reunión. Un acta firmada sigue intacta mientras
  -- su rectificación está abierta, que es justo lo que antes no se cumplía.
  if acta_private.minutes_sellada(old.id) then
    raise exception 'Un acta sellada no se puede modificar ni borrar.' using errcode = '23514';
  end if;

  if estado in ('signed', 'sent') then
    raise exception 'Finalized minutes cannot be modified.' using errcode = '23514';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;

end $function$;

revoke all on function acta_private.protect_finalized_minutes() from public, anon, authenticated;

-- El listado de una versión se congela en cuanto esa versión queda sellada.
-- Sin esto, las firmas de la v2 podrían quedar atadas a un listado que cambió
-- después, y la evidencia no valdría nada.
create function acta_private.lock_sealed_roster() returns trigger
language plpgsql security definer set search_path = '' as $$
declare objetivo uuid;
begin
  objetivo := coalesce(new.minutes_id, old.minutes_id);
  if acta_private.minutes_sellada(objetivo) then
    raise exception 'El listado de un acta sellada está cerrado.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.minutes_id is distinct from old.minutes_id then
    raise exception 'Participación intransferible entre versiones.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function acta_private.lock_sealed_roster() from public, anon, authenticated;

create trigger lock_sealed_roster
before insert or update or delete on public.minutes_roster
for each row execute function acta_private.lock_sealed_roster();

-- ---------------------------------------------------------------------------
-- 6. Permisos y aislamiento
-- ---------------------------------------------------------------------------
alter table public.minutes_roster enable row level security;

-- Se lee el listado de las actas de la propia institución, y nada más. El
-- aislamiento se apoya en el mismo camino que el resto del expediente:
-- acta → reunión → institución del perfil que pregunta.
create policy minutes_roster_read on public.minutes_roster for select using (
  exists (
    select
    from public.minutes a
    join public.meetings m on m.id = a.meeting_id
    where a.id = minutes_roster.minutes_id
      and m.institution_id = (select institution_id from public.profiles where id = auth.uid())
  )
);

-- Escribir es cosa del servidor, por las funciones de abajo. Igual que con
-- `plaud_catalogue`: un listado de firmantes que el navegador pudiera tocar no
-- sería un registro, sería una sugerencia.
revoke all on public.minutes_roster from public, anon, authenticated;
grant select on public.minutes_roster to authenticated;
grant select, insert, update, delete on public.minutes_roster to service_role;

-- ---------------------------------------------------------------------------
-- 7. Abrir una rectificación
-- ---------------------------------------------------------------------------
create function public.create_minutes_rectification(
  p_minutes uuid, p_reason text, p_additional jsonb default '[]'::jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
  origen public.minutes;
  ultima public.minutes;
  existente public.minutes;
  nueva uuid := gen_random_uuid();
  persona jsonb;
  copiados int := 0;
  anadidos int := 0;
begin
  select m0.* into strict m
  from public.meetings m0
  join public.minutes a0 on a0.meeting_id = m0.id
  where a0.id = p_minutes
  for update of m0;

  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'Solo el docente responsable puede rectificar el acta.' using errcode = '42501';
  end if;

  select * into strict origen from public.minutes where id = p_minutes;

  -- **Idempotente.** Si ya se abrió la rectificación de esta versión, se
  -- devuelve esa. Repetir la operación no crea una segunda v2.
  select * into existente from public.minutes where supersedes_minutes_id = p_minutes;
  if found then
    return existente.id;
  end if;

  select * into strict ultima from public.minutes
  where meeting_id = m.id order by version desc limit 1;
  if ultima.id <> p_minutes then
    raise exception 'Solo se rectifica la última versión del acta.' using errcode = '23514';
  end if;

  -- Rectificar es corregir algo **sellado**. Un acta sin firmas ni PDF se
  -- edita por el camino normal, y confundir las dos cosas llenaría el
  -- historial de versiones de ruido.
  if not acta_private.minutes_sellada(p_minutes) then
    raise exception 'Esta acta no está firmada: edítela en lugar de rectificarla.' using errcode = '23514';
  end if;

  if jsonb_typeof(p_additional) is distinct from 'array' or jsonb_array_length(p_additional) > 28 then
    raise exception 'Listado de incorporaciones no válido.' using errcode = '22023';
  end if;

  if length(btrim(coalesce(p_reason, ''))) not between 10 and 2000 then
    raise exception 'El motivo de la rectificación es obligatorio.' using errcode = '22023';
  end if;

  update public.meetings set status = 'rectifying' where id = m.id;

  -- El contenido se copia **íntegro**: acuerdos, compromisos y seguimiento son
  -- lo que la rectificación corrige, no lo que descarta. La transcripción y la
  -- grabación cuelgan de la reunión, así que no hay nada que copiar.
  insert into public.minutes (
    id, meeting_id, version, status, summary, meeting_reason,
    topics_json, facts_json, agreements_json, commitments_json, follow_up_json,
    pending_items_json, contradictions_json, language_flags_json, review_warnings_json,
    edited_content_json, accepted_language_flags, generator, model,
    supersedes_minutes_id, rectification_reason, rectified_by, rectified_at
  )
  select
    nueva, origen.meeting_id, ultima.version + 1, 'draft', origen.summary, origen.meeting_reason,
    origen.topics_json, origen.facts_json, origen.agreements_json, origen.commitments_json,
    origen.follow_up_json, origen.pending_items_json, origen.contradictions_json,
    origen.language_flags_json, origen.review_warnings_json,
    origen.edited_content_json, origen.accepted_language_flags, origen.generator, origen.model,
    p_minutes, btrim(p_reason), auth.uid(), now();

  -- El listado parte de quienes estuvieron en la sesión, con su papel.
  insert into public.minutes_roster (
    minutes_id, source_participant_id, display_name, participant_type,
    position_title, department, chair, secretary, required_signer
  )
  select nueva, p.id, p.display_name, p.participant_type,
         p.position_title, p.department, p.chair, p.secretary, p.required_signer
  from public.meeting_participants p
  where p.meeting_id = m.id;
  get diagnostics copiados = row_count;

  for persona in select value from jsonb_array_elements(p_additional) loop
    insert into public.minutes_roster (
      minutes_id, source_participant_id, display_name, participant_type,
      position_title, department, chair, secretary, required_signer
    ) values (
      nueva, null, btrim(persona->>'display_name'), 'other',
      nullif(btrim(coalesce(persona->>'position_title', '')), ''),
      nullif(btrim(coalesce(persona->>'department', '')), ''),
      false, false, coalesce(persona->'required_signer' = 'true'::jsonb, false)
    );
    anadidos := anadidos + 1;
  end loop;

  if not exists (select from public.minutes_roster where minutes_id = nueva and required_signer) then
    raise exception 'La versión rectificada necesita al menos un firmante.' using errcode = '23514';
  end if;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (
    m.institution_id, auth.uid(), m.id, 'minutes.rectification_created',
    jsonb_build_object(
      'minutes_id', nueva,
      'version', ultima.version + 1,
      'supersedes_minutes_id', p_minutes,
      'supersedes_version', origen.version,
      'reason', btrim(p_reason),
      'roster_copied', copiados,
      'roster_added', anadidos,
      'added_names', (select coalesce(jsonb_agg(r.display_name order by r.display_name), '[]'::jsonb)
                      from public.minutes_roster r
                      where r.minutes_id = nueva and r.source_participant_id is null),
      'required_signers', (select count(*) from public.minutes_roster
                           where minutes_id = nueva and required_signer)
    )
  );

  return nueva;
end $$;
revoke all on function public.create_minutes_rectification(uuid, text, jsonb) from public, anon;
grant execute on function public.create_minutes_rectification(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Añadir una persona al listado de la rectificación
-- ---------------------------------------------------------------------------
create function public.add_rectification_participant(p_minutes uuid, p_person jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
  a public.minutes;
  fila uuid;
  nombre text := btrim(coalesce(p_person->>'display_name', ''));
begin
  select m0.* into strict m
  from public.meetings m0 join public.minutes a0 on a0.meeting_id = m0.id
  where a0.id = p_minutes for update of m0;

  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'Solo el docente responsable puede editar el listado.' using errcode = '42501';
  end if;

  select * into strict a from public.minutes where id = p_minutes;
  if a.supersedes_minutes_id is null or a.status <> 'draft' then
    raise exception 'Solo se añaden personas a una rectificación en borrador.' using errcode = '23514';
  end if;
  if length(nombre) not between 2 and 160 then
    raise exception 'El nombre de la persona es obligatorio.' using errcode = '22023';
  end if;

  -- **Idempotente por nombre.** Repetir la llamada devuelve la fila que ya
  -- existe en lugar de duplicar a la persona.
  select id into fila from public.minutes_roster
  where minutes_id = p_minutes and display_name = nombre;
  if found then
    return fila;
  end if;

  insert into public.minutes_roster (
    minutes_id, source_participant_id, display_name, participant_type,
    position_title, department, chair, secretary, required_signer
  ) values (
    p_minutes, null, nombre, 'other',
    nullif(btrim(coalesce(p_person->>'position_title', '')), ''),
    nullif(btrim(coalesce(p_person->>'department', '')), ''),
    false, false, coalesce(p_person->'required_signer' = 'true'::jsonb, false)
  ) returning id into fila;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), m.id, 'minutes.rectification_participant_added',
    jsonb_build_object('minutes_id', p_minutes, 'roster_id', fila, 'display_name', nombre,
      'required_signer', coalesce(p_person->'required_signer' = 'true'::jsonb, false)));

  return fila;
end $$;
revoke all on function public.add_rectification_participant(uuid, jsonb) from public, anon;
grant execute on function public.add_rectification_participant(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Desistir de una rectificación
-- ---------------------------------------------------------------------------
--
-- Solo mientras no esté sellada. Retira la versión en borrador y devuelve la
-- reunión a firmada, de modo que el historial no acumule versiones fantasma.
create function public.cancel_minutes_rectification(p_minutes uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; a public.minutes;
begin
  select m0.* into strict m
  from public.meetings m0 join public.minutes a0 on a0.meeting_id = m0.id
  where a0.id = p_minutes for update of m0;

  if auth.uid() is null or auth.uid() <> m.teacher_id then
    raise exception 'Solo el docente responsable puede desistir.' using errcode = '42501';
  end if;

  select * into strict a from public.minutes where id = p_minutes;
  if a.supersedes_minutes_id is null then
    raise exception 'Esta acta no es una rectificación.' using errcode = '23514';
  end if;
  if acta_private.minutes_sellada(p_minutes) then
    raise exception 'La rectificación ya está firmada: no se puede desistir.' using errcode = '23514';
  end if;

  delete from public.minutes_roster where minutes_id = p_minutes;
  delete from public.minutes where id = p_minutes;
  update public.meetings set status = 'signed' where id = m.id;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), m.id, 'minutes.rectification_cancelled',
    jsonb_build_object('minutes_id', p_minutes, 'version', a.version,
                       'supersedes_minutes_id', a.supersedes_minutes_id));
end $$;
revoke all on function public.cancel_minutes_rectification(uuid) from public, anon;
grant execute on function public.cancel_minutes_rectification(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Firmar una versión rectificada
-- ---------------------------------------------------------------------------
create or replace function acta_private.meeting_can_be_signed(target_meeting uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select from public.meetings m join public.minutes a on a.meeting_id = m.id
    where m.id = target_meeting and a.status = 'approved' and (
      (m.meeting_kind = 'family' and acta_private.family_verified_can_be_signed(m.id))
      or exists(select from public.handwritten_signatures h where h.minutes_id = a.id)
      or exists(select from public.minutes_roster r where r.minutes_id = a.id and r.required_signer)))
$$;
revoke all on function acta_private.meeting_can_be_signed(uuid) from public, anon;
grant execute on function acta_private.meeting_can_be_signed(uuid) to authenticated, service_role;

create function public.sign_rectification(p_minutes uuid, p_signatures jsonb, p_version text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.meetings;
  a public.minutes;
  r public.minutes_roster;
  item jsonb;
  consentimiento text;
  esperados int := 0;
begin
  select m0.* into strict m
  from public.meetings m0 join public.minutes a0 on a0.meeting_id = m0.id
  where a0.id = p_minutes for update of m0;

  if auth.uid() is null or auth.uid() <> m.teacher_id
     or not exists(select from public.institutions i join public.profiles t on t.institution_id = i.id
                   where i.id = m.institution_id and i.handwriting_authorized and t.id = auth.uid()) then
    raise exception 'Firma presencial no autorizada' using errcode = '42501';
  end if;

  select * into strict a from public.minutes where id = p_minutes for update;
  if a.supersedes_minutes_id is null then
    raise exception 'Esta acta no es una rectificación: use sign_handwritten.' using errcode = '23514';
  end if;
  if a.status <> 'approved' or m.status <> 'rectifying'
     or p_version is distinct from 'aceptacion-firma-v1-2026-08'
     or jsonb_typeof(p_signatures) is distinct from 'array' then
    raise exception 'Revise el estado y la versión del acta rectificada.' using errcode = '23514';
  end if;
  if acta_private.minutes_sellada(p_minutes) then
    raise exception 'Esta versión ya está firmada.' using errcode = '23514';
  end if;

  -- Se congela el listado durante la operación: nadie entra ni sale mientras
  -- se recogen las firmas.
  perform id from public.minutes_roster where minutes_id = p_minutes for update;

  for r in select * from public.minutes_roster where minutes_id = p_minutes and required_signer loop
    select value into strict item
    from jsonb_array_elements(p_signatures) where value->>'roster_id' = r.id::text;

    -- Quien estuvo en la sesión mantiene la exigencia de consentimiento de
    -- grabación. Quien no estuvo **no** puede consentir una grabación en la
    -- que no participó: acredita solo la aceptación del texto, y así queda
    -- registrado. El PDF los distingue; el documento no puede dar a entender
    -- que todos estuvieron allí.
    if r.source_participant_id is not null then
      select p.consent_status into consentimiento
      from public.meeting_participants p where p.id = r.source_participant_id;
      if consentimiento is distinct from 'granted' then
        raise exception 'Falta el consentimiento de grabación de un asistente.' using errcode = '23514';
      end if;
    end if;

    if item->'accepted' is distinct from 'true'::jsonb
       or item->>'signer_name' is distinct from r.display_name
       or not coalesce((item->>'signature_path') ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$', false)
       or length(item->>'signature_path') > 400000 then
      raise exception 'Firma o aceptación pendiente' using errcode = '23514';
    end if;

    insert into public.handwritten_signatures (
      minutes_id, participant_id, roster_id, signer_name, signer_role,
      position_title, signature_path, acceptance_text_version, signed_by
    ) values (
      p_minutes, null, r.id, r.display_name, r.participant_type,
      r.position_title, item->>'signature_path', p_version, auth.uid()
    );
    esperados := esperados + 1;
  end loop;

  if esperados = 0 or esperados <> jsonb_array_length(p_signatures) then
    raise exception 'Firmantes incorrectos' using errcode = '23514';
  end if;

  update public.meetings set status = 'signed' where id = m.id;

  insert into public.audit_logs (institution_id, actor_id, meeting_id, action, metadata_json)
  values (m.institution_id, auth.uid(), m.id, 'minutes.rectification_signed',
    jsonb_build_object(
      'minutes_id', p_minutes, 'version', a.version,
      'supersedes_minutes_id', a.supersedes_minutes_id,
      'method', 'manuscrita_declarada', 'count', esperados,
      'acceptance_text_version', p_version,
      'presentes', (select count(*) from public.minutes_roster
                    where minutes_id = p_minutes and required_signer and source_participant_id is not null),
      'suscriben_rectificacion', (select count(*) from public.minutes_roster
                    where minutes_id = p_minutes and required_signer and source_participant_id is null)));
end $$;
revoke all on function public.sign_rectification(uuid, jsonb, text) from public, anon;
grant execute on function public.sign_rectification(uuid, jsonb, text) to authenticated;

commit;
