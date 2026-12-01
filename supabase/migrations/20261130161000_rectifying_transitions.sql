-- Transiciones de estado para la rectificación.
--
-- La migración anterior añadió el estado `rectifying` a la restricción de la
-- tabla, pero la máquina de estados vive en `acta_private.protect_meeting_status`
-- y seguía rechazando `signed → rectifying` con un `23514`. Esto lo completa.
--
-- Solo se abren dos caminos, y ninguno afloja nada:
--
--   signed     → rectifying   abrir una rectificación
--   rectifying → signed       firmarla, o desistir de ella
--
-- Desde `rectifying` **no** se puede ir a `draft`, a `sent` ni a ningún estado
-- anterior: una reunión en rectificación no es una reunión reabierta. Su acta
-- firmada sigue sellada todo el tiempo, y lo único que cambia es que puede
-- nacer una versión nueva al lado.
begin;

create or replace function acta_private.protect_meeting_status()
returns trigger language plpgsql security invoker set search_path = '' as $function$
declare
    valid_transition boolean;
begin

    if new.status is not distinct from old.status then
        return new;
    end if;

    valid_transition := case old.status

        when 'scheduled' then
            new.status in ('ready')

        when 'ready' then
            new.status in ('recording')

        when 'recording' then
            new.status in ('processing', 'ready')

        when 'processing' then
            new.status in ('draft', 'ready')

        when 'draft' then
            new.status in ('processing', 'approved')

        when 'approved' then
            new.status in ('signed', 'draft')

        -- Una reunión firmada puede entrar en rectificación, y seguir su curso
        -- hacia el envío. Lo que no puede es retroceder: el acta ya está
        -- sellada y `protect_finalized_minutes` lo impide de todos modos.
        when 'signed' then
            new.status in ('sent', 'rectifying')

        -- De la rectificación solo se sale volviendo a firmada: o se firma la
        -- versión nueva, o se desiste y se retira. No hay tercera salida.
        when 'rectifying' then
            new.status in ('signed')

        when 'sent' then
            false

        else false

    end;

    if valid_transition is not true then
        raise exception
            'Invalid meeting status transition: % -> %',
            old.status,
            new.status
            using errcode = '23514';
    end if;

    return new;

end $function$;

revoke all on function acta_private.protect_meeting_status() from public, anon, authenticated;

commit;
