-- ACTA PRO · pruebas de seguridad: sesiones de captura con dispositivo externo
--
-- Comprueban lo que una aplicacion movil no debe poder hacer aunque lo intente:
-- abrir una sesion ya grabando, saltarse estados, abrir dos capturas sobre la
-- misma reunion -que seria pagar dos transcripciones del mismo audio-, escribir
-- directamente en las tablas, o ver lo de otra institucion.
--
-- Revierte siempre.

\set ON_ERROR_STOP on

BEGIN;

SET LOCAL client_min_messages TO WARNING;

CREATE TEMP TABLE results (
    id serial primary key,
    name text not null,
    passed boolean not null,
    detail text
) ON COMMIT DROP;

GRANT ALL ON results TO authenticated;
GRANT ALL ON SEQUENCE results_id_seq TO authenticated;

CREATE FUNCTION pg_temp.expect(test_name text, condition boolean)
RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
    INSERT INTO results (name, passed, detail)
    VALUES (test_name, coalesce(condition, false), NULL);
END;
$fn$;

CREATE FUNCTION pg_temp.expect_failure(test_name text, stmt text)
RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
    BEGIN
        EXECUTE stmt;
        INSERT INTO results (name, passed, detail)
        VALUES (test_name, false, 'deberia haber fallado y no fallo');
    EXCEPTION WHEN others THEN
        INSERT INTO results (name, passed, detail)
        VALUES (test_name, true, left(SQLERRM, 42));
    END;
END;
$fn$;

CREATE FUNCTION pg_temp.expect_success(test_name text, stmt text)
RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
    BEGIN
        EXECUTE stmt;
        INSERT INTO results (name, passed, detail) VALUES (test_name, true, 'ok');
    EXCEPTION WHEN others THEN
        INSERT INTO results (name, passed, detail)
        VALUES (test_name, false, left(SQLERRM, 42));
    END;
END;
$fn$;

-- ------------------------------------------------------------ datos ficticios
-- Dos instituciones, para poder comprobar el aislamiento.

INSERT INTO auth.users (id, email) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'docente.cap@test.invalid'),
  ('d1000000-0000-4000-8000-000000000002', 'ajena.cap@test.invalid');

INSERT INTO public.institutions (id, name) VALUES
  ('d1000000-0000-4000-8000-0000000000a1', 'Institucion de captura'),
  ('d1000000-0000-4000-8000-0000000000a2', 'Institucion ajena');

INSERT INTO public.profiles (id, full_name, email, role, institution_id) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'Docente Captura',
   'docente.cap@test.invalid', 'teacher', 'd1000000-0000-4000-8000-0000000000a1'),
  ('d1000000-0000-4000-8000-000000000002', 'Docente Ajena',
   'ajena.cap@test.invalid', 'teacher', 'd1000000-0000-4000-8000-0000000000a2');

INSERT INTO public.students (id, institution_id, full_name) VALUES
  ('d1000000-0000-4000-8000-0000000000b1', 'd1000000-0000-4000-8000-0000000000a1', 'Estudiante Captura');

INSERT INTO public.meetings (id, institution_id, teacher_id, student_id, title, status)
VALUES ('d1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
        'd1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-0000000000b1',
        'Captura con dispositivo','scheduled');

-- -------------------------------------------- KK · la maquina de estados

SELECT pg_temp.expect_failure('KK1 una sesion no nace grabando',
  $q$INSERT INTO public.capture_sessions
       (id, meeting_id, institution_id, actor_id, source, state, idempotency_key)
     VALUES ('d1000000-0000-4000-8000-0000000000f9',
             'd1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
             'd1000000-0000-4000-8000-000000000001','plaud','recording','k-mala')$q$);

INSERT INTO public.capture_sessions
    (id, meeting_id, institution_id, actor_id, source, idempotency_key)
VALUES ('d1000000-0000-4000-8000-0000000000f1',
        'd1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
        'd1000000-0000-4000-8000-000000000001','plaud','k-1');

SELECT pg_temp.expect('KK2 nace en disconnected',
  (SELECT state = 'disconnected' FROM public.capture_sessions
    WHERE id = 'd1000000-0000-4000-8000-0000000000f1'));

SELECT pg_temp.expect_success('KK3 disconnected -> connecting',
  $q$UPDATE public.capture_sessions SET state='connecting'
     WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

SELECT pg_temp.expect_success('KK4 connecting -> connected',
  $q$UPDATE public.capture_sessions SET state='connected'
     WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

SELECT pg_temp.expect_failure('KK5 no se salta de connected a transcribing',
  $q$UPDATE public.capture_sessions SET state='transcribing'
     WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

SELECT pg_temp.expect_failure('KK6 ni de connected a completed',
  $q$UPDATE public.capture_sessions SET state='completed'
     WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

SELECT pg_temp.expect_success('KK7 el camino completo hasta completed',
  $q$UPDATE public.capture_sessions SET state='recording'
       WHERE id='d1000000-0000-4000-8000-0000000000f1';
     UPDATE public.capture_sessions SET state='transferring'
       WHERE id='d1000000-0000-4000-8000-0000000000f1';
     UPDATE public.capture_sessions SET state='transcribing'
       WHERE id='d1000000-0000-4000-8000-0000000000f1';
     UPDATE public.capture_sessions SET state='completed'
       WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

SELECT pg_temp.expect_failure('KK8 completed es terminal',
  $q$UPDATE public.capture_sessions SET state='recording'
     WHERE id='d1000000-0000-4000-8000-0000000000f1'$q$);

-- -------------------------------------------- LL · duplicados y reintentos

SELECT pg_temp.expect_failure('LL1 la misma clave de idempotencia no se repite',
  $q$INSERT INTO public.capture_sessions
       (meeting_id, institution_id, actor_id, source, idempotency_key)
     VALUES ('d1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
             'd1000000-0000-4000-8000-000000000001','plaud','k-1')$q$);

-- La sesion anterior esta completada, asi que se puede abrir otra.
INSERT INTO public.capture_sessions
    (id, meeting_id, institution_id, actor_id, source, idempotency_key)
VALUES ('d1000000-0000-4000-8000-0000000000f2',
        'd1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
        'd1000000-0000-4000-8000-000000000001','plaud','k-2');

UPDATE public.capture_sessions SET state='connecting'
 WHERE id='d1000000-0000-4000-8000-0000000000f2';

SELECT pg_temp.expect_failure('LL2 no hay dos capturas vivas en la misma reunion',
  $q$INSERT INTO public.capture_sessions
       (meeting_id, institution_id, actor_id, source, idempotency_key)
     VALUES ('d1000000-0000-4000-8000-0000000000c1','d1000000-0000-4000-8000-0000000000a1',
             'd1000000-0000-4000-8000-000000000001','plaud','k-3')$q$);

SELECT pg_temp.expect_success('LL3 tras un fallo se puede reintentar',
  $q$UPDATE public.capture_sessions SET state='failed'
       WHERE id='d1000000-0000-4000-8000-0000000000f2';
     UPDATE public.capture_sessions SET state='connecting'
       WHERE id='d1000000-0000-4000-8000-0000000000f2'$q$);

SELECT pg_temp.expect_failure('LL4 la identidad de la sesion es inmutable',
  $q$UPDATE public.capture_sessions
       SET institution_id='d1000000-0000-4000-8000-0000000000a2'
     WHERE id='d1000000-0000-4000-8000-0000000000f2'$q$);

-- -------------------------------------------- MM · nada de esto desde el navegador

SELECT pg_temp.expect('MM1 authenticated no escribe sesiones',
  NOT has_table_privilege('authenticated', 'public.capture_sessions', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.capture_sessions', 'UPDATE'));

SELECT pg_temp.expect('MM2 el registro de eventos es de solo anadir',
  NOT has_table_privilege('service_role', 'public.capture_events', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.capture_events', 'DELETE'));

SELECT pg_temp.expect('MM3 anon no toca ninguna de las dos',
  NOT has_table_privilege('anon', 'public.capture_sessions', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.capture_events', 'SELECT'));

-- -------------------------------------------- NN · aislamiento institucional

SET LOCAL request.jwt.claims =
  '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT pg_temp.expect('NN1 una docente ajena no ve la sesion',
  (SELECT count(*) = 0 FROM public.capture_sessions
    WHERE meeting_id = 'd1000000-0000-4000-8000-0000000000c1'));

RESET ROLE;

SET LOCAL request.jwt.claims =
  '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';
SET LOCAL ROLE authenticated;

SELECT pg_temp.expect('NN2 la docente de la reunion si las ve',
  (SELECT count(*) = 2 FROM public.capture_sessions
    WHERE meeting_id = 'd1000000-0000-4000-8000-0000000000c1'));

RESET ROLE;

\echo ''
SELECT CASE WHEN passed THEN '  PASA  ' ELSE '  FALLA ' END
       || rpad(name, 50) || coalesce(detail, '') AS "sesiones de captura"
FROM results ORDER BY id;

\echo ''
SELECT count(*) FILTER (WHERE passed) || ' / ' || count(*) || ' superadas'
  AS "total" FROM results;

DO $chk$
DECLARE failed integer;
BEGIN
    SELECT count(*) INTO failed FROM results WHERE NOT passed;
    IF failed > 0 THEN
        RAISE EXCEPTION 'Fallaron % prueba(s) de seguridad', failed;
    END IF;
END;
$chk$;

ROLLBACK;
