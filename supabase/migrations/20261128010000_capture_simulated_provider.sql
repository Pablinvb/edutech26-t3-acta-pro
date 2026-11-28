-- Admite `simulado` como proveedor de transcripción de una sesión de captura.
--
-- Hace falta para poder recorrer el flujo completo -captura, audio, proveedor,
-- segmentos, hablantes, acta- sin dispositivo físico y sin credenciales de
-- PLAUD, que es la única forma de probarlo hoy.
--
-- La alternativa era dejar `provider` en NULL durante las pruebas simuladas, y
-- es peor: una fila que no dice de dónde salió su transcripción se lee, meses
-- después, como si hubiera salido de una reunión. Que el registro lo diga es el
-- punto. `simulado` solo lo escribe la aplicación con DEMO_MODE activo, y no es
-- una alternativa de producción.

ALTER TABLE public.capture_sessions
    DROP CONSTRAINT capture_sessions_provider_check;

ALTER TABLE public.capture_sessions
    ADD CONSTRAINT capture_sessions_provider_check
    CHECK (provider IS NULL OR provider IN ('plaud', 'deepgram', 'simulado'));
