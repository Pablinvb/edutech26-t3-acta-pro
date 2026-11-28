-- Actividad del cliente y reserva durable antes de contactar al proveedor.
ALTER TABLE public.capture_sessions
    -- Última vez que la aplicación de captura dijo que seguía viva. `NULL`
    -- significa «nunca lo dijo», no «hace mucho».
    ADD COLUMN last_seen_at timestamptz,
    -- `false` con `provider` puesto = se pidió y no se sabe si salió bien.
    ADD COLUMN provider_confirmed boolean NOT NULL DEFAULT false;

-- Las referencias y transcripciones completadas preceden a la reserva previa.
UPDATE public.capture_sessions SET provider_confirmed = true
WHERE provider IS NOT NULL AND (provider_transcription_id IS NOT NULL OR state = 'completed');

CREATE UNIQUE INDEX capture_plaud_external_ref ON public.capture_sessions(provider_transcription_id)
WHERE provider = 'plaud' AND provider_transcription_id IS NOT NULL;

-- Índice para el barrido: busca lo que no ha terminado, ordenado por actividad.
CREATE INDEX capture_sessions_actividad
    ON public.capture_sessions (institution_id, updated_at)
    WHERE state NOT IN ('completed', 'failed');

-- ------------------------------------------------- la guarda, actualizada

-- Se reescribe la función completa porque PostgreSQL no admite parchear un
-- cuerpo. Cambia una sola cosa respecto a la versión anterior: `last_seen_at` y
-- `provider_confirmed` se dejan pasar sin cambio de estado, para que un latido
-- no tenga que fingir una transición.
CREATE OR REPLACE FUNCTION acta_private.protect_capture_state() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    permitidas text[];
BEGIN
    -- La identidad de la sesión no cambia nunca.
    IF NEW.meeting_id IS DISTINCT FROM OLD.meeting_id
       OR NEW.institution_id IS DISTINCT FROM OLD.institution_id
       OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
    THEN
        RAISE EXCEPTION 'La identidad de la sesión de captura es inmutable.'
            USING ERRCODE = '42501';
    END IF;

    -- Una vez reservado, el proveedor no cambia. Cambiarlo a mitad significaría
    -- que se pidió a uno y se cobró a otro, y es la forma de pagar dos veces
    -- esquivando la reserva.
    IF OLD.provider IS NOT NULL AND NEW.provider IS DISTINCT FROM OLD.provider THEN
        RAISE EXCEPTION 'El proveedor de una captura reservada no se puede cambiar.'
            USING ERRCODE = '42501';
    END IF;

    -- Una confirmación no se deshace: si se pudiera, un cliente podría volver a
    -- pedir -y pagar- una transcripción ya solicitada.
    IF OLD.provider_confirmed AND NOT NEW.provider_confirmed THEN
        RAISE EXCEPTION 'Una solicitud confirmada no se puede desconfirmar.'
            USING ERRCODE = '42501';
    END IF;

    IF OLD.provider_transcription_id IS NOT NULL AND
       NEW.provider_transcription_id IS DISTINCT FROM OLD.provider_transcription_id THEN
        RAISE EXCEPTION 'La referencia del proveedor es inmutable.';
    END IF;

    IF OLD.provider IS NULL AND NEW.provider IS NOT NULL OR
       NOT OLD.provider_confirmed AND NEW.provider_confirmed THEN
        INSERT INTO public.audit_logs(institution_id, meeting_id, action, metadata_json)
        VALUES (NEW.institution_id, NEW.meeting_id,
          CASE WHEN NEW.provider_confirmed THEN 'capture.provider_confirmed' ELSE 'capture.provider_reserved' END,
          jsonb_build_object('session_id', NEW.id, 'provider', NEW.provider));
    END IF;

    IF NEW.state = OLD.state THEN
        NEW.updated_at = now();
        RETURN NEW;
    END IF;

    permitidas := CASE OLD.state
        WHEN 'disconnected'  THEN ARRAY['connecting', 'failed']
        WHEN 'connecting'    THEN ARRAY['connected', 'disconnected', 'failed']
        WHEN 'connected'     THEN ARRAY['recording', 'disconnected', 'failed']
        WHEN 'recording'     THEN ARRAY['transferring', 'failed']
        WHEN 'transferring'  THEN ARRAY['transcribing', 'failed']
        WHEN 'transcribing'  THEN ARRAY['completed', 'failed']
        WHEN 'completed'     THEN ARRAY[]::text[]
        WHEN 'failed'        THEN ARRAY['connecting', 'disconnected']
    END;

    IF NOT (NEW.state = ANY(permitidas)) THEN
        RAISE EXCEPTION 'Transición de captura inválida: % -> %', OLD.state, NEW.state
            USING ERRCODE = '23514';
    END IF;

    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION acta_private.protect_capture_state() FROM PUBLIC, anon, authenticated;
