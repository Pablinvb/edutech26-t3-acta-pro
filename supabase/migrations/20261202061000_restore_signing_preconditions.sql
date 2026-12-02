begin;
create or replace function acta_private.meeting_can_be_signed(target_meeting uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select from public.meetings m
    join lateral (select id,status,supersedes_minutes_id from public.minutes where meeting_id=m.id order by version desc limit 1) a on true
    where m.id=target_meeting and a.status='approved' and case
    when a.supersedes_minutes_id is not null then
      exists(select from public.minutes_roster r where r.minutes_id=a.id and r.required_signer)
      and not exists(select from public.minutes_roster r where r.minutes_id=a.id and r.required_signer
        and not exists(select from public.handwritten_signatures h where h.minutes_id=a.id and h.roster_id=r.id))
    when m.meeting_kind='family' then
      acta_private.family_verified_can_be_signed(m.id)
      or (exists(select from public.handwritten_signatures h where h.minutes_id=a.id and h.signer_role='teacher')
       and exists(select from public.handwritten_signatures h where h.minutes_id=a.id and h.signer_role='representative'))
    else
      exists(select from public.meeting_participants p where p.meeting_id=m.id and p.required_signer)
      and not exists(select from public.meeting_participants p where p.meeting_id=m.id and p.required_signer
        and not exists(select from public.handwritten_signatures h where h.minutes_id=a.id and h.participant_id=p.id))
    end
  );
$$;

create function acta_private.require_current_signatures() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status is distinct from new.status and new.status='signed'
    and not acta_private.meeting_can_be_signed(new.id) then
    raise exception 'La versión vigente requiere todas las firmas obligatorias' using errcode='23514';
  end if;
  return new;
end $$;

create trigger require_current_signatures before update of status on public.meetings
for each row execute function acta_private.require_current_signatures();
commit;
