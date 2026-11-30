-- Catálogo de grabaciones de PLAUD por docente.
--
-- ## Por qué existe esta tabla
--
-- PLAUD **no ofrece** ninguna vía oficial para que un servidor remoto lea las
-- grabaciones de una cuenta personal. Comprobado en su especificación OpenAPI
-- de autenticación, en la del Enterprise API y en la documentación del CLI y el
-- MCP: no hay flujo de código de autorización para terceros, ni scopes, ni
-- registro de `redirect_uri`. El detalle, en `docs/PLAUD_CLOUD_REMOTO.md`.
--
-- Lo único que puede hablar con la cuenta es el CLI oficial, autenticado en el
-- equipo de la persona. De ahí la arquitectura: un agente local lee el catálogo
-- y **lo publica aquí**, con conexiones salientes y autenticado como el propio
-- docente. Esta tabla es ese catálogo publicado.
--
-- La consecuencia buena: el docente entra en ACTA PRO desde cualquier equipo y
-- ve sus grabaciones **sin que el agente esté encendido**, porque lo que mira
-- es esta tabla. El agente solo hace falta para sincronizar y para traer el
-- audio de una grabación que se pida importar.
--
-- ## Qué NO guarda
--
-- No guarda audio, ni transcripción, ni ningún token de PLAUD. Guarda lo que
-- hace falta para enseñar una lista y seguir el rastro de una importación:
-- identificador, título, fecha, duración y en qué estado está.

CREATE TABLE public.plaud_catalogue (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    institution_id uuid NOT NULL REFERENCES public.institutions ON DELETE CASCADE,
    -- El dueño de la grabación. Nunca se comparte entre docentes: la cuenta de
    -- PLAUD es personal y su catálogo también.
    teacher_id uuid NOT NULL REFERENCES public.profiles ON DELETE CASCADE,

    -- Identificador de PLAUD, con la forma que usa su CLI.
    file_id text NOT NULL CHECK (file_id ~ '^f_[a-f0-9]{32}$'),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
    recorded_at timestamptz,
    seconds numeric CHECK (seconds IS NULL OR (seconds > 0 AND seconds <= 43200)),

    -- Petición de importación. La hace el docente desde la interfaz, y el
    -- agente la recoge cuando sincroniza. Así la importación se puede pedir
    -- desde cualquier equipo aunque el agente esté en otro.
    requested_meeting_id uuid REFERENCES public.meetings ON DELETE SET NULL,
    requested_at timestamptz,

    -- Resultado. `capture_session_id` ata la grabación de PLAUD con la captura
    -- de ACTA PRO, que es lo que permite decir «esta ya se importó» sin
    -- adivinarlo.
    capture_session_id uuid REFERENCES public.capture_sessions ON DELETE SET NULL,
    imported_at timestamptz,
    failure_reason text CHECK (failure_reason IS NULL OR length(failure_reason) <= 300),

    synced_at timestamptz NOT NULL DEFAULT now(),

    -- Una fila por grabación y docente. Es lo que hace idempotente la
    -- sincronización: el agente puede reenviar el catálogo entero sin duplicar.
    UNIQUE (teacher_id, file_id)
);

-- El listado se ordena de la más reciente a la más antigua, que es como se
-- enseña y como se consulta siempre.
CREATE INDEX plaud_catalogue_por_docente
    ON public.plaud_catalogue (teacher_id, recorded_at DESC NULLS LAST);

-- Lo que el agente consulta: qué se ha pedido importar y aún no se importó.
CREATE INDEX plaud_catalogue_pendientes
    ON public.plaud_catalogue (teacher_id)
    WHERE requested_meeting_id IS NOT NULL AND capture_session_id IS NULL;

ALTER TABLE public.plaud_catalogue ENABLE ROW LEVEL SECURITY;

-- Lectura: **solo sus propias grabaciones**. No basta con la institución: dos
-- docentes del mismo centro tienen cuentas de PLAUD distintas y el catálogo de
-- uno no es asunto del otro.
CREATE POLICY plaud_catalogue_read ON public.plaud_catalogue FOR SELECT
    USING (
        teacher_id = auth.uid()
        AND institution_id = (SELECT institution_id FROM public.profiles WHERE id = auth.uid())
    );

-- Escritura: ninguna desde el navegador ni desde el agente directamente. Pasa
-- por las rutas de ACTA PRO, que autentican y comprueban la institución antes,
-- igual que con las sesiones de captura.
REVOKE ALL ON public.plaud_catalogue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.plaud_catalogue TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.plaud_catalogue TO service_role;

-- Sin DELETE, tampoco para el rol de servicio. Una grabación que desaparece
-- del catálogo sin dejar rastro es una importación que nadie puede auditar
-- después. Si deja de estar en PLAUD, la fila se queda con su historia.
