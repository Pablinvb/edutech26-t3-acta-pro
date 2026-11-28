-- El acta guardada dice quién la escribió de verdad.
--
-- `finish_generation` fijaba `generator='anthropic'` a fuego. Mientras el único
-- proveedor era Anthropic eso era cierto por construcción, pero deja de serlo
-- en cuanto existe un proveedor simulado para las pruebas: un borrador que no
-- vio ningún modelo quedaba registrado como si lo hubiera escrito uno.
--
-- Es la clase de inexactitud que no molesta hoy y envenena después. Dentro de
-- seis meses, alguien que audite por qué un acta dice lo que dice encontraría
-- `anthropic` en la fila y buscaría el fallo en el modelo.
--
-- Arreglo: el trabajo declara su proveedor y la función lo copia.
--
-- **No cambia el comportamiento existente.** La columna nace con
-- `'anthropic'` por omisión, de modo que cualquier trabajo que no la especifique
-- -incluidos los que ya estén en la cola- se guarda exactamente como antes.

ALTER TABLE public.generation_jobs
    ADD COLUMN generator text NOT NULL DEFAULT 'anthropic'
        CHECK (generator IN ('anthropic', 'demo'));

-- Se reescribe la función completa porque PostgreSQL no admite parchear un
-- cuerpo. Lo único que cambia respecto a la versión anterior es el literal
-- 'anthropic' del INSERT, que pasa a ser `j.generator`.
CREATE OR REPLACE FUNCTION public.finish_generation(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  j public.generation_jobs;
  m public.meetings;
  result_id uuid;
  p_content jsonb;
  draft_version integer;
BEGIN
  SELECT * INTO STRICT j FROM public.generation_jobs WHERE id=p_id FOR UPDATE;
  IF j.state='completed' THEN RETURN j.minutes_id; END IF;
  SELECT * INTO STRICT m FROM public.meetings WHERE id=j.meeting_id FOR UPDATE;
  p_content := j.result;
  IF j.state <> 'generated' OR m.status NOT IN ('processing','draft') OR m.institution_id<>j.institution_id OR
     NOT EXISTS(SELECT FROM public.profiles p WHERE p.id=j.actor_id AND p.institution_id=m.institution_id AND (p.role='admin' OR p.id=m.teacher_id))
  THEN RAISE EXCEPTION 'Job unavailable'; END IF;
  SELECT coalesce(max(version),0)+1 INTO draft_version FROM public.minutes WHERE meeting_id=m.id;
  INSERT INTO public.minutes(meeting_id,version,status,generator,model,summary,meeting_reason,topics_json,facts_json,
    agreements_json,commitments_json,follow_up_json,pending_items_json,contradictions_json,language_flags_json,review_warnings_json)
  VALUES(m.id,draft_version,'draft',j.generator,j.model,p_content->>'summary',p_content->>'meeting_reason',
    p_content->'topics',p_content->'facts',p_content->'agreements',p_content->'commitments',p_content->'follow_up',
    p_content->'pending_items',p_content->'contradictions',p_content->'language_flags',p_content->'review_warnings') RETURNING id INTO result_id;
  UPDATE public.meetings SET status='draft' WHERE id=m.id AND status='processing';
  UPDATE public.generation_jobs SET state='completed',result=NULL,minutes_id=result_id,touched_at=now() WHERE id=j.id;
  INSERT INTO public.audit_logs(institution_id,meeting_id,actor_id,action,metadata_json)
    VALUES(m.institution_id,m.id,j.actor_id,'minutes.generated',jsonb_build_object('version',draft_version,'job_id',j.id,'generator',j.generator));
  RETURN result_id;
END;
$$;

-- Se vuelven a declarar los privilegios: `CREATE OR REPLACE` conserva los de la
-- función anterior, pero dejarlo implícito significa que nadie lo comprueba.
REVOKE ALL ON FUNCTION public.finish_generation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_generation(uuid) TO service_role;
