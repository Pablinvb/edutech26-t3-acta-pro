begin;
create function acta_private.protect_signed_meeting_details() returns trigger language plpgsql set search_path='' as $$
begin
 if new.meeting_kind is distinct from old.meeting_kind or
 (old.status in ('signed','sent') and (new.title,new.venue,new.reason,new.agenda,new.scheduled_at) is distinct from
 (old.title,old.venue,old.reason,old.agenda,old.scheduled_at))
 then raise exception 'La identidad o el contenido de la reunión finalizada son inmutables'; end if;
 return new;
end $$;
create trigger protect_signed_meeting_details before update on public.meetings for each row execute function acta_private.protect_signed_meeting_details();
create function acta_private.protect_handwritten_evidence() returns trigger language plpgsql set search_path='' as $$
begin
 raise exception 'No se puede modificar una firma manuscrita registrada';
end $$;
create trigger protect_handwritten_evidence before update or delete on public.handwritten_signatures for each row execute function acta_private.protect_handwritten_evidence();
commit;
