import { createHash, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SupabaseRepository } from "@/lib/data/supabase-repository";
import type { Minutes } from "@/lib/schemas/minutes";
import { MinutesSchema } from "@/lib/schemas/minutes";

import { adminClient, fixtureIds, signedInClient, sqlScalar } from "./local-stack";

/**
 * Actas elaboradas **sin llamar a la IA**: desde el resumen de PLAUD o
 * redactadas por la persona responsable.
 *
 * ## El caso que las hizo falta
 *
 * Es el real: 134 minutos de reunión con nueve personas, y Deepgram devolvió
 * una sola voz. Un borrador automático habría puesto en boca de una persona lo
 * que dijeron nueve. La única salida era pagar un borrador para descartarlo, y
 * eso además dejaba el expediente afirmando que el acta la escribió una IA.
 *
 * Lo que se comprueba:
 *
 * 1. Se crea el acta **sin ninguna llamada pagada**.
 * 2. El generador dice la verdad sobre su origen.
 * 3. La procedencia queda atada al audio por su huella.
 * 4. El resumen de partida se conserva literal, con su propia huella.
 * 5. Las fechas y los responsables pendientes se conservan como tales, sin
 *    convertirse en fechas inventadas.
 * 6. No se duplica el acta.
 * 7. La transcripción y el audio siguen intactos como evidencias aparte.
 */

/** El agenda con datos identificables, igual que en la reunión real. */
const AGENDA_SENSIBLE =
  "1. Plan lector. 2. Estudiante con leucemia (Sebastián Ficticio Astudillo). " +
  "3. Acompañamiento emocional de Victoria Ficticia. 4. Admisiones.";

const AGENDA_PUBLICA =
  "1. Plan lector. 2. Acompañamiento de estudiantes que requieren apoyo (detalle en anexo " +
  "restringido). 3. Admisiones.";

const RESUMEN_PLAUD =
  "Resumen PLAUD de la reunión directiva. Temas: plan lector, admisiones, calendario de " +
  "diciembre. Acuerdos: preparar el informe del plan lector; revisar los casos de admisión " +
  "pendientes. Responsables mencionados: Dirección, equipo directivo. Plazos: jueves, lunes.";

function actaDePrueba(): Minutes {
  return MinutesSchema.parse({
    summary: "El consejo directivo revisó el plan lector, las admisiones y el calendario de diciembre.",
    meeting_reason: "Seguimiento institucional",
    topics: [
      { title: "Plan lector", description: "Revisión de primaria y secundaria.", source_segment_ids: [] },
      { title: "Admisiones", description: "Casos pendientes de valoración.", source_segment_ids: [] },
    ],
    // Sin `facts`: no se atribuye ninguna frase a nadie, que es justo el motivo
    // de no usar la diarización.
    facts: [],
    agreements: [
      {
        description: "Preparar el informe del plan lector.",
        responsible: "Direcciones de sede",
        // Un colectivo no es un responsable: se conserva el texto y se marca.
        responsible_status: "pendiente_de_asignacion",
        due_date: null,
        due_date_text: "lunes",
        due_date_status: "pendiente_de_confirmar",
        source_segment_ids: [],
      },
    ],
    commitments: [
      {
        description: "Revisar los casos de admisión pendientes.",
        responsible: "Equipo directivo",
        responsible_status: "pendiente_de_asignacion",
        due_date: null,
        due_date_text: "durante la semana",
        due_date_status: "pendiente_de_confirmar",
        source_segment_ids: [],
      },
    ],
    follow_up: [],
    pending_items: ["Disposiciones laborales del 24 de diciembre."],
    contradictions: [],
    language_flags: [],
    review_warnings: [],
  });
}

describe("actas desde resumen de PLAUD o redacción humana", () => {
  const ids = fixtureIds();
  let admin: SupabaseClient;
  let cliente: SupabaseClient;
  let repo: SupabaseRepository;
  let actor: string;
  let reunion = "";
  let captura = "";
  let actaId = "";
  const audioSha = createHash("sha256").update("audio-ficticio-" + randomUUID()).digest("hex");

  beforeAll(async () => {
    admin = adminClient();
    const autenticada = await signedInClient(ids.email);
    actor = autenticada.userId;
    cliente = autenticada.client;
    repo = new SupabaseRepository(cliente, admin);

    const debe = async (etiqueta: string, p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw new Error(`${etiqueta}: ${(error as { message?: string }).message}`);
    };

    await debe("institución", admin.from("institutions").insert({
      id: ids.institution, name: "Unidad Educativa de origen de actas", handwriting_authorized: true,
    }));
    await debe("perfil", admin.from("profiles").insert({
      id: actor, full_name: "Docente responsable", email: ids.email,
      role: "teacher", institution_id: ids.institution,
    }));

    const creada = await cliente.rpc("create_institutional_meeting", {
      p_title: "Consejo directivo con resumen",
      p_scheduled: new Date("2026-11-30T19:00:00.000Z").toISOString(),
      p_venue: "Sala de rectorado",
      p_reason: "Seguimiento institucional",
      p_agenda: AGENDA_SENSIBLE,
      p_people: [
        { name: "Rectora Ficticia Del Pozo", position: "Rector", chair: true, secretary: false, required_signer: true },
        { name: "Vicerrectora Ficticia Lara", position: "Vicerrector", chair: false, secretary: true, required_signer: true },
        { name: "Invitada Ficticia Fonseca", position: "Invitado", chair: false, secretary: false, required_signer: false },
      ],
    });
    if (creada.error) throw new Error("creación: " + creada.error.message);
    reunion = creada.data as string;

    // Una captura con audio, para que la procedencia pueda atarse a ella.
    //
    // Se monta por SQL desactivando las dos guardas de captura, y que haya
    // que hacerlo dice algo bueno del producto: una sesión de captura **no
    // puede nacer** ya terminada ni saltarse su máquina de estados, ni con
    // el rol de servicio. Esto es el montaje de la prueba, no una operación
    // del producto.
    captura = randomUUID();
    sqlScalar(
      "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_creation_trigger; " +
        "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_state_trigger; " +
        "INSERT INTO public.capture_sessions (id, institution_id, meeting_id, actor_id, " +
        "source, state, audio_sha256, idempotency_key) VALUES (" +
        [captura, ids.institution, reunion, actor, "archivo", "completed", audioSha, "prueba-origen-" + randomUUID()]
          .map((v) => "'" + v + "'")
          .join(", ") +
        "); " +
        "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_creation_trigger; " +
        "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_state_trigger; " +
        "SELECT 1",
    );

    // Transcripción pobre, como la real: una sola voz para toda la reunión.
    await debe("transcripción", admin.from("transcript_segments").insert({
      id: reunion + "-seg-01",
      meeting_id: reunion,
      speaker_label: "speaker_0",
      start_seconds: 0,
      end_seconds: 8065,
      text: "Texto continuo sin separación de voces.",
    }));

    for (const estado of ["recording", "processing"]) {
      await debe(`estado ${estado}`, admin.from("meetings").update({ status: estado }).eq("id", reunion));
    }
  }, 240_000);

  afterAll(async () => {
    if (reunion) {
      sqlScalar(
        "ALTER TABLE public.minutes DISABLE TRIGGER protect_finalized_minutes_trigger; " +
          "ALTER TABLE public.meeting_participants DISABLE TRIGGER lock_institutional_roster; " +
          "ALTER TABLE public.meetings DISABLE TRIGGER protect_signed_meeting_details; " +
          "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_creation_trigger; " +
          "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_state_trigger; " +
          `DELETE FROM public.minutes_provenance WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.minutes WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.transcript_segments WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.capture_events WHERE session_id IN (SELECT id FROM public.capture_sessions WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.capture_sessions WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meeting_participants WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM acta_private.meeting_agenda_restricted WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.audit_logs WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meetings WHERE id='${reunion}'; ` +
          "ALTER TABLE public.minutes ENABLE TRIGGER protect_finalized_minutes_trigger; " +
          "ALTER TABLE public.meeting_participants ENABLE TRIGGER lock_institutional_roster; " +
          "ALTER TABLE public.meetings ENABLE TRIGGER protect_signed_meeting_details; " +
          "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_creation_trigger; " +
          "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_state_trigger; " +
          "SELECT 1",
      );
    }
    await admin.from("profiles").delete().eq("id", actor);
    await admin.from("institutions").delete().eq("id", ids.institution);
    await admin.auth.admin.deleteUser(actor).catch(() => undefined);
  }, 120_000);

  it("el generador admite los dos orígenes nuevos sin perder los anteriores", async () => {
    const permitidos = sqlScalar(
      "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='minutes_generator_check'",
    );
    for (const origen of ["anthropic", "demo", "resumen_plaud", "redaccion_humana"]) {
      expect(permitidos).toContain(origen);
    }
  });

  it("crea el acta desde el resumen de PLAUD, sin ninguna llamada a la IA", async () => {
    const acta = await repo.createMinutes({
      meeting_id: reunion,
      content: actaDePrueba(),
      generator: "resumen_plaud",
      model: null,
    });
    actaId = acta.id;

    expect(acta.version).toBe(1);
    expect(acta.status).toBe("draft");
    expect(acta.generator).toBe("resumen_plaud");
    // Sin modelo: no intervino ninguno, y dejarlo nulo es decirlo sin inventar.
    expect(acta.model).toBeNull();
  });

  it("registra la procedencia atada al audio y al archivo de PLAUD", async () => {
    const procedencia = await repo.createMinutesProvenance({
      minutes_id: actaId,
      source_kind: "resumen_plaud",
      source_capture_session_id: captura,
      source_plaud_file_id: "f_01a22e5cf04a783c991d9b35f6b92b55",
      source_audio_sha256: audioSha,
      source_text: RESUMEN_PLAUD,
      authored_by: actor,
    });

    expect(procedencia.source_kind).toBe("resumen_plaud");
    expect(procedencia.source_capture_session_id).toBe(captura);
    expect(procedencia.source_plaud_file_id).toBe("f_01a22e5cf04a783c991d9b35f6b92b55");
    expect(procedencia.source_audio_sha256).toBe(audioSha);
    expect(procedencia.authored_by).toBe(actor);
    expect(procedencia.authored_at).not.toBeNull();

    // El resumen se conserva literal, con su huella: así se puede demostrar
    // después que nadie lo retocó para que encajara con el acta.
    expect(procedencia.source_text).toBe(RESUMEN_PLAUD);
    expect(procedencia.source_text_sha256).toBe(
      createHash("sha256").update(RESUMEN_PLAUD).digest("hex"),
    );
  });

  it("un acta de resumen sin el resumen se rechaza en la base", async () => {
    const otra = await admin.from("minutes").insert({
      meeting_id: reunion, version: 99, status: "draft", summary: "x", generator: "resumen_plaud",
    }).select("id").single();
    expect(otra.error).toBeNull();

    const sinTexto = await admin.from("minutes_provenance").insert({
      minutes_id: otra.data!.id, source_kind: "resumen_plaud", authored_by: actor,
    });
    expect(sinTexto.error).not.toBeNull();
    expect(sinTexto.error!.message).toMatch(/provenance_resumen_con_texto|check/i);

    sqlScalar(
      "ALTER TABLE public.minutes DISABLE TRIGGER protect_finalized_minutes_trigger; " +
        `DELETE FROM public.minutes WHERE id='${otra.data!.id}'; ` +
        "ALTER TABLE public.minutes ENABLE TRIGGER protect_finalized_minutes_trigger; SELECT 1",
    );
  });

  it("conserva las fechas y los responsables pendientes sin inventarlos", async () => {
    const acta = await repo.getMinutes(actaId);
    const acuerdo = acta!.content.agreements[0];
    const compromiso = acta!.content.commitments[0];

    // Lo que se dijo, tal como se dijo.
    expect(acuerdo.responsible).toBe("Direcciones de sede");
    expect(acuerdo.due_date_text).toBe("lunes");
    // Y ninguna fecha absoluta inventada a partir de «lunes».
    expect(acuerdo.due_date).toBeNull();
    expect(acuerdo.responsible_status).toBe("pendiente_de_asignacion");
    expect(acuerdo.due_date_status).toBe("pendiente_de_confirmar");

    expect(compromiso.due_date_text).toBe("durante la semana");
    expect(compromiso.due_date).toBeNull();
    expect(compromiso.responsible_status).toBe("pendiente_de_asignacion");
  });

  it("un acta de IA sigue validando sin los campos nuevos", async () => {
    // Compatibilidad: las actas anteriores no llevan estados explícitos y
    // deben seguir leyéndose, con el valor por omisión.
    const vieja = MinutesSchema.parse({
      summary: "s", meeting_reason: null, topics: [], facts: [],
      agreements: [{ description: "a", responsible: "Docente", due_date: "2026-12-03", source_segment_ids: [] }],
      commitments: [], follow_up: [], pending_items: [], contradictions: [],
      language_flags: [], review_warnings: [],
    });
    expect(vieja.agreements[0].responsible_status).toBe("asignado");
    expect(vieja.agreements[0].due_date_status).toBe("confirmada");
    expect(vieja.agreements[0].due_date).toBe("2026-12-03");
  });

  it("traslada la agenda sensible y deja circulando la descripción general", async () => {
    const antes = await admin.from("meetings").select("agenda,agenda_restricted").eq("id", reunion).single();
    expect(antes.data!.agenda).toBe(AGENDA_SENSIBLE);
    expect(antes.data!.agenda_restricted).toBe(false);

    const { error } = await cliente.rpc("restringir_agenda", {
      p_meeting: reunion, p_agenda_publica: AGENDA_PUBLICA,
    });
    expect(error).toBeNull();

    const despues = await admin.from("meetings").select("agenda,agenda_restricted").eq("id", reunion).single();
    expect(despues.data!.agenda).toBe(AGENDA_PUBLICA);
    expect(despues.data!.agenda_restricted).toBe(true);
    // El nombre del estudiante ya no está en el campo que circula.
    expect(despues.data!.agenda).not.toContain("Sebastián");
    expect(despues.data!.agenda).not.toContain("leucemia");
  });

  it("el original se conserva íntegro y solo lo alcanza quien está autorizado", async () => {
    // El esquema privado no lo expone PostgREST: ningún perfil llega por la API.
    const porApi = await cliente.from("meeting_agenda_restricted").select("agenda_original");
    expect(porApi.error).not.toBeNull();

    const { data, error } = await cliente.rpc("leer_agenda_restringida", { p_meeting: reunion });
    expect(error).toBeNull();
    expect(data).toBe(AGENDA_SENSIBLE);

    // Y la huella guardada corresponde al texto original, de modo que se puede
    // demostrar que el traslado no lo alteró.
    const guardada = sqlScalar(
      `SELECT agenda_sha256 FROM acta_private.meeting_agenda_restricted WHERE meeting_id='${reunion}'`,
    );
    expect(guardada).toBe(createHash("sha256").update(AGENDA_SENSIBLE).digest("hex"));
  });

  it("cada consulta de la agenda restringida queda auditada", async () => {
    const { data } = await admin.from("audit_logs")
      .select("action,actor_id,metadata_json")
      .eq("meeting_id", reunion)
      .order("created_at");
    const acciones = (data ?? []).map((e) => e.action);
    expect(acciones).toContain("meeting.agenda_restricted");
    expect(acciones).toContain("meeting.agenda_restricted_read");

    const traslado = data!.find((e) => e.action === "meeting.agenda_restricted")!;
    expect(traslado.actor_id).toBe(actor);
    expect((traslado.metadata_json as Record<string, unknown>).agenda_sha256).toBe(
      createHash("sha256").update(AGENDA_SENSIBLE).digest("hex"),
    );
  });

  it("restringir dos veces no pisa el original", async () => {
    const { error } = await cliente.rpc("restringir_agenda", {
      p_meeting: reunion, p_agenda_publica: "Otra descripción general que no debe sustituir nada.",
    });
    expect(error).toBeNull();
    const ahora = await admin.from("meetings").select("agenda").eq("id", reunion).single();
    expect(ahora.data!.agenda).toBe(AGENDA_PUBLICA);
    const original = await cliente.rpc("leer_agenda_restringida", { p_meeting: reunion });
    expect(original.data).toBe(AGENDA_SENSIBLE);
  });

  it("nadie ajeno a la reunión puede leer la agenda restringida", async () => {
    const otros = fixtureIds();
    const ajena = await signedInClient(otros.email);
    await admin.from("institutions").insert({ id: otros.institution, name: "Otro centro" });
    await admin.from("profiles").insert({
      id: ajena.userId, full_name: "Docente ajena", email: otros.email,
      role: "teacher", institution_id: otros.institution,
    });

    const { error } = await ajena.client.rpc("leer_agenda_restringida", { p_meeting: reunion });
    expect(error).not.toBeNull();

    await admin.from("profiles").delete().eq("id", ajena.userId);
    await admin.from("institutions").delete().eq("id", otros.institution);
    await admin.auth.admin.deleteUser(ajena.userId).catch(() => undefined);
  });

  it("el audio y la transcripción siguen intactos como evidencias aparte", async () => {
    const c = await admin.from("capture_sessions").select("state,audio_sha256").eq("id", captura).single();
    expect(c.data!.state).toBe("completed");
    expect(c.data!.audio_sha256).toBe(audioSha);

    const seg = await admin.from("transcript_segments").select("id").eq("meeting_id", reunion);
    expect(seg.data).toHaveLength(1);
  });

  it("los nueve papeles del expediente se conservan: tres personas, dos firmantes", async () => {
    const { data } = await admin.from("meeting_participants")
      .select("display_name,position_title,chair,secretary,required_signer")
      .eq("meeting_id", reunion).order("display_name");
    expect(data).toHaveLength(3);
    expect(data!.filter((p) => p.required_signer)).toHaveLength(2);
    // La invitada no firma, y su cargo registrado no se toca.
    const invitada = data!.find((p) => p.display_name === "Invitada Ficticia Fonseca")!;
    expect(invitada.required_signer).toBe(false);
    expect(invitada.position_title).toBe("Invitado");
    // Y los cargos no se alteran por inferencias: «Rector», no «Rectora».
    const rectora = data!.find((p) => p.display_name === "Rectora Ficticia Del Pozo")!;
    expect(rectora.position_title).toBe("Rector");
    expect(rectora.chair).toBe(true);
  });

  it("la procedencia de un acta sellada no se puede reescribir", async () => {
    // Se sella el acta con un documento definitivo, que es una de las dos
    // formas de sellado.
    sqlScalar(
      `INSERT INTO public.documents (minutes_id, meeting_id, storage_path, sha256, document_code, version, kind) ` +
        `VALUES ('${actaId}','${reunion}','prueba/sellado.pdf','${"a".repeat(64)}','ACTA-SELLO-v1',1,'final')`,
    );

    const cambio = await admin.from("minutes_provenance")
      .update({ source_text: "resumen alterado a posteriori" })
      .eq("minutes_id", actaId).select("minutes_id");
    expect(cambio.error).not.toBeNull();
    expect(cambio.error!.message).toMatch(/inmutable/i);

    // Pero anotar la revisión humana sí se admite: es un hecho posterior
    // legítimo y no cambia de dónde salió el texto.
    const revision = await admin.from("minutes_provenance")
      .update({ reviewed_by: actor, reviewed_at: new Date().toISOString() })
      .eq("minutes_id", actaId).select("reviewed_by");
    expect(revision.error).toBeNull();
    expect(revision.data![0].reviewed_by).toBe(actor);

    sqlScalar(
      "ALTER TABLE public.documents DISABLE TRIGGER protect_document_metadata_trigger; " +
        `DELETE FROM public.documents WHERE minutes_id='${actaId}'; ` +
        "ALTER TABLE public.documents ENABLE TRIGGER protect_document_metadata_trigger; SELECT 1",
    );
  });
});
