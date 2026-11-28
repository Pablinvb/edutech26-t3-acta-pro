-- Sesiones de captura con dispositivo externo, y su registro de eventos.
--
-- Prepara la infraestructura para que una aplicación intermediaria -ACTA PRO
-- Connect- pueda capturar con un dispositivo PLAUD y contarle a ACTA PRO por
-- dónde va. **No activa nada**: sin credenciales de PLAUD y sin esa aplicación,
-- estas tablas se quedan vacías y la aplicación se comporta igual que hoy.
--
-- Se aplica el mismo principio que al resto del proyecto: la autoridad está en
-- Postgres. Una aplicación móvil que informe de un estado imposible, o que
-- intente tocar la sesión de otra institución, no lo consigue porque la
-- interfaz se lo oculte, sino porque la base lo rechaza.

CREATE TABLE public.capture_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id uuid NOT NULL REFERENCES public.meetings ON DELETE CASCADE,
    institution_id uuid NOT NULL REFERENCES public.institutions ON DELETE CASCADE,
    actor_id uuid NOT NULL REFERENCES public.profiles ON DELETE CASCADE,

    source text NOT NULL
        CHECK (source IN ('microfono', 'plaud', 'archivo')),
    state text NOT NULL DEFAULT 'disconnected'
        CHECK (state IN ('disconnected', 'connecting', 'connected', 'recording',
                         'transferring', 'transcribing', 'completed', 'failed')),

    -- Modelo tal como lo reporta el SDK. Nunca el número de serie completo:
    -- identifica un aparato concreto y no hace falta para nada aquí.
    device_model text,

    -- Idempotencia. La aplicación móvil reintenta cuando se le cae la red, y
    -- sin esto cada reintento abriría una sesión nueva sobre la misma reunión.
    idempotency_key text NOT NULL,

    audio_path text,
    audio_sha256 text CHECK (audio_sha256 IS NULL OR audio_sha256 ~ '^[a-f0-9]{64}$'),
    provider text CHECK (provider IS NULL OR provider IN ('plaud', 'deepgram')),
    provider_transcription_id text,

    -- Motivo legible de un fallo. No el error crudo del proveedor, que puede
    -- traer fragmentos de lo que se dijo en la reunión.
    failure_reason text,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (meeting_id, idempotency_key)
);

-- Una sola captura **sin terminar** por reunión. Es lo que impide que dos
-- dispositivos -o el mismo dos veces- acaben pidiendo dos transcripciones del
-- mismo audio y pagándolas ambas.
--
-- Solo se excluyen los dos estados que significan «esto ya acabó». En
-- particular **no** se excluye `disconnected`, aunque sea el estado inicial:
-- si se excluyera, siempre se podría crear una sesión más, porque toda sesión
-- nace ahí, y el índice no serviría de nada hasta que la primera avanzara.
--
-- La consecuencia es deliberada: una sesión abandonada en `disconnected`
-- bloquea la reunión hasta que alguien la marque `failed`. De eso se encarga la
-- recuperación periódica, igual que con los trabajos de generación.
CREATE UNIQUE INDEX capture_sessions_activa
    ON public.capture_sessions (meeting_id)
    WHERE state NOT IN ('completed', 'failed');

CREATE INDEX capture_sessions_por_reunion ON public.capture_sessions (meeting_id);

ALTER TABLE public.capture_sessions ENABLE ROW LEVEL SECURITY;

-- Lectura: solo quien pueda acceder a la reunión. La aplicación web la usa
-- para mostrar el progreso.
CREATE POLICY capture_sessions_read ON public.capture_sessions FOR SELECT
    USING (acta_private.can_access_meeting(meeting_id));

-- Escritura: ninguna desde el navegador ni desde la aplicación móvil. Pasa por
-- las rutas de ACTA PRO, que autentican y comprueban la institución antes.
REVOKE ALL ON public.capture_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.capture_sessions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.capture_sessions TO service_role;

-- ---------------------------------------------------------------- eventos

CREATE TABLE public.capture_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES public.capture_sessions ON DELETE CASCADE,
    institution_id uuid NOT NULL REFERENCES public.institutions ON DELETE CASCADE,
    event text NOT NULL
        CHECK (event IN ('device.connected', 'recording.started', 'recording.stopped',
                         'audio.transferred', 'transcription.requested',
                         'transcription.completed', 'transcription.failed')),
    state text NOT NULL,
    -- Recuentos e identificadores, nunca contenido de la reunión.
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX capture_events_por_sesion ON public.capture_events (session_id, created_at);

ALTER TABLE public.capture_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY capture_events_read ON public.capture_events FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.capture_sessions s
            WHERE s.id = capture_events.session_id
              AND acta_private.can_access_meeting(s.meeting_id)
        )
    );

-- El registro es de solo añadir, como la auditoría: sin UPDATE ni DELETE para
-- nadie. Un historial que se puede reescribir no sirve para reconstruir qué
-- pasó cuando una captura falló a mitad.
REVOKE ALL ON public.capture_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.capture_events TO authenticated;

-- `service_role` tampoco edita ni borra. En Supabase ese rol recibe `ALL` por
-- privilegios predeterminados, de modo que conceder solo lectura e inserción no
-- basta: hay que retirar lo demás explícitamente. Sin este `REVOKE`, «de solo
-- añadir» sería una intención, no una propiedad.
REVOKE ALL ON public.capture_events FROM service_role;
GRANT SELECT, INSERT ON public.capture_events TO service_role;

-- ------------------------------------------------- guarda de la máquina

CREATE FUNCTION acta_private.protect_capture_state() RETURNS trigger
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

CREATE TRIGGER protect_capture_state_trigger
    BEFORE UPDATE ON public.capture_sessions
    FOR EACH ROW EXECUTE FUNCTION acta_private.protect_capture_state();

-- Una sesión nace siempre desconectada: nadie abre una captura declarando que
-- ya está grabando.
CREATE FUNCTION acta_private.protect_capture_creation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.state <> 'disconnected' THEN
        RAISE EXCEPTION 'Una sesión de captura nace en disconnected, no en %.', NEW.state
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION acta_private.protect_capture_creation() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER protect_capture_creation_trigger
    BEFORE INSERT ON public.capture_sessions
    FOR EACH ROW EXECUTE FUNCTION acta_private.protect_capture_creation();
