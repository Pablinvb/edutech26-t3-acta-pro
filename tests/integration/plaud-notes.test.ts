import { createHash, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  bloquesDelEsquema,
  interlocutoresDe,
  intervencionesDePlaud,
} from "@/lib/plaud/resumen";

import { adminClient, fixtureIds, signedInClient, sqlScalar } from "./local-stack";

/**
 * El contenido de PLAUD dentro de ACTA PRO.
 *
 * ## Qué se está protegiendo
 *
 * Dos cosas, y las dos importan por separado.
 *
 * **La fidelidad.** Si al guardar se pierde una intervención, se renumera una
 * voz o se desplaza una marca de tiempo, el acta que salga de ahí atribuirá
 * algo a quien no lo dijo o lo situará en otro momento de la reunión. La prueba
 * usa 1400 intervenciones con diez voces —el mismo orden de magnitud que la
 * reunión real— y comprueba que entran y salen idénticas.
 *
 * **La confidencialidad.** La transcripción literal de la reunión real contiene
 * la conversación sobre la salud de menores con nombre y apellido. Por eso el
 * texto vive en `acta_private`, que PostgREST no expone, y se lee por funciones
 * que comprueban autorización y auditan. Aquí se comprueba que por la API de
 * datos **no hay forma de llegar**, que un docente de otra institución no
 * puede, y que cada consulta deja rastro.
 *
 * El contenido de las muestras es ficticio: los datos de salud reales no entran
 * en el repositorio ni como dato de prueba.
 */

/** Genera una transcripción del tamaño de la real, con contenido inventado. */
function transcripcionFicticia(intervenciones: number, voces: number): string {
  const lineas = ["", "Transcript: Reunión ficticia de prueba", ""];
  for (let i = 0; i < intervenciones; i += 1) {
    const inicio = i * 5;
    const fin = inicio + 4;
    const marca = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    const voz = (i % voces) + 1;
    lineas.push(`[${marca(inicio)} - ${marca(fin)}] Interlocutor ${voz}: Intervención número ${i + 1}.`);
  }
  return lineas.join("\n");
}

const ESQUEMA_FICTICIO = [
  "",
  "Transcript: Reunión ficticia de prueba",
  "",
  "[00:05 - 10:16] Primer bloque temático",
  "[10:24 - 45:49] Segundo bloque temático",
  "[46:23 - 116:40] Tercer bloque temático",
].join("\n");

const RESUMEN_FICTICIO = `[](plaud://image?type=summaryCard&id=c_0000)

**Una reunión de coordinación** revisó el calendario y las actividades.

## Calendario escolar

Se trataron las fechas de evaluación.

- Evaluaciones: pendientes de confirmar.

## Plan lector

Se programó una revisión.

## Tareas pendientes

**@dirección (equipo directivo)**

- Confirmar las fechas.

**@responsable de pagos**

- Revisar los convenios.
`;

const INTERVENCIONES = 1400;
const VOCES = 10;

describe("contenido de PLAUD: fidelidad y confidencialidad", () => {
  const ids = fixtureIds();
  let admin: SupabaseClient;
  let cliente: SupabaseClient;
  let actor: string;
  let reunion = "";
  let notesId = "";
  let participantes: { id: string; display_name: string }[] = [];
  const transcripcion = transcripcionFicticia(INTERVENCIONES, VOCES);
  const archivo = "f_" + randomUUID().replace(/-/g, "");
  const audioSha = createHash("sha256").update("audio-" + randomUUID()).digest("hex");

  beforeAll(async () => {
    admin = adminClient();
    const autenticada = await signedInClient(ids.email);
    actor = autenticada.userId;
    cliente = autenticada.client;

    const debe = async (etiqueta: string, p: PromiseLike<{ error: unknown }>) => {
      const { error } = await p;
      if (error) throw new Error(`${etiqueta}: ${(error as { message?: string }).message}`);
    };

    await debe("institución", admin.from("institutions").insert({
      id: ids.institution, name: "Unidad Educativa de contenido PLAUD",
    }));
    await debe("perfil", admin.from("profiles").insert({
      id: actor, full_name: "Docente responsable", email: ids.email,
      role: "teacher", institution_id: ids.institution,
    }));

    const creada = await cliente.rpc("create_institutional_meeting", {
      p_title: "Consejo directivo con contenido de PLAUD",
      p_scheduled: new Date("2026-11-30T19:00:00.000Z").toISOString(),
      p_venue: "Sala de rectorado",
      p_reason: "Seguimiento institucional",
      p_agenda: "1. Calendario. 2. Plan lector.",
      p_people: [
        { name: "Rectora Ficticia", position: "Rector", chair: true, secretary: false, required_signer: true },
        { name: "Vicerrectora Ficticia", position: "Vicerrector", chair: false, secretary: true, required_signer: true },
        { name: "Invitada Ficticia", position: "Invitado", chair: false, secretary: false, required_signer: false },
      ],
    });
    if (creada.error) throw new Error("creación: " + creada.error.message);
    reunion = creada.data as string;

    const gente = await admin.from("meeting_participants")
      .select("id,display_name").eq("meeting_id", reunion).order("display_name");
    participantes = gente.data ?? [];

    // La fila de metadatos y el contenido, por el mismo camino que la ruta.
    const notas = await admin.from("plaud_recording_notes").insert({
      institution_id: ids.institution,
      meeting_id: reunion,
      teacher_id: actor,
      plaud_file_id: archivo,
      recording_title: "Reunión ficticia de prueba",
      duration_seconds: 8040,
      audio_sha256: audioSha,
      summary_sha256: createHash("sha256").update(RESUMEN_FICTICIO).digest("hex"),
      transcript_sha256: createHash("sha256").update(transcripcion).digest("hex"),
      outline_sha256: createHash("sha256").update(ESQUEMA_FICTICIO).digest("hex"),
      imported_by: actor,
    }).select("id").single();
    if (notas.error) throw new Error("notas: " + notas.error.message);
    notesId = notas.data.id;

    const inter = intervencionesDePlaud(transcripcion);
    const bloques = bloquesDelEsquema(ESQUEMA_FICTICIO);
    const guardado = await admin.rpc("guardar_contenido_plaud", {
      p_notes: notesId,
      p_summary: RESUMEN_FICTICIO,
      p_transcript: transcripcion,
      p_outline: ESQUEMA_FICTICIO,
      p_segments: inter.map((i, n) => ({
        ordinal: n + 1, start_seconds: i.inicioSegundos, end_seconds: i.finSegundos,
        speaker_label: i.interlocutor, text: i.texto,
      })),
      p_blocks: bloques.map((b, n) => ({
        ordinal: n + 1, start_seconds: b.inicioSegundos, end_seconds: b.finSegundos, title: b.titulo,
      })),
    });
    if (guardado.error) throw new Error("contenido: " + guardado.error.message);
  }, 300_000);

  afterAll(async () => {
    if (reunion) {
      sqlScalar(
        "ALTER TABLE public.meeting_participants DISABLE TRIGGER lock_institutional_roster; " +
          `DELETE FROM public.plaud_speaker_map WHERE notes_id IN (SELECT id FROM public.plaud_recording_notes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.plaud_recording_notes WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meeting_participants WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.audit_logs WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meetings WHERE id='${reunion}'; ` +
          "ALTER TABLE public.meeting_participants ENABLE TRIGGER lock_institutional_roster; " +
          "SELECT 1",
      );
    }
    await admin.from("profiles").delete().eq("id", actor);
    await admin.from("institutions").delete().eq("id", ids.institution);
    await admin.auth.admin.deleteUser(actor).catch(() => undefined);
  }, 120_000);

  it("guarda las 1400 intervenciones sin perder ninguna", async () => {
    const { data } = await admin.from("plaud_recording_notes")
      .select("segment_count,speaker_count,outline_count").eq("id", notesId).single();
    // Los recuentos los recalcula la base de lo que de verdad entró, no de lo
    // que la aplicación dijo que iba a entrar.
    expect(data!.segment_count).toBe(INTERVENCIONES);
    expect(data!.speaker_count).toBe(VOCES);
    expect(data!.outline_count).toBe(3);
  });

  it("conserva las marcas de tiempo y el texto literal de cada intervención", async () => {
    const { data, error } = await cliente.rpc("leer_intervenciones_plaud", {
      p_meeting: reunion, p_limite: 3, p_desplazamiento: 0,
    });
    expect(error).toBeNull();
    expect(data![0]).toMatchObject({
      ordinal: 1, start_seconds: 0, end_seconds: 4,
      speaker_label: "Interlocutor 1", text: "Intervención número 1.",
    });
    expect(data![1]).toMatchObject({ ordinal: 2, start_seconds: 5, speaker_label: "Interlocutor 2" });
    expect(Number(data![0].total)).toBe(INTERVENCIONES);
  });

  it("sitúa bien la última intervención, con minutos de tres cifras", async () => {
    const { data } = await cliente.rpc("leer_intervenciones_plaud", {
      p_meeting: reunion, p_limite: 1, p_desplazamiento: INTERVENCIONES - 1,
    });
    const ultima = data![0];
    expect(ultima.ordinal).toBe(INTERVENCIONES);
    // 1400 intervenciones de 5 s: la última empieza en el segundo 6995.
    expect(ultima.start_seconds).toBe((INTERVENCIONES - 1) * 5);
  });

  it("enumera las diez voces con su recuento, sin renumerarlas", async () => {
    const { data, error } = await cliente.rpc("leer_voces_plaud", { p_meeting: reunion });
    expect(error).toBeNull();
    expect(data).toHaveLength(VOCES);
    expect(data!.map((v: { speaker_label: string }) => v.speaker_label)).toEqual(
      interlocutoresDe(intervencionesDePlaud(transcripcion)),
    );
    expect(data!.every((v: { intervenciones: number }) => Number(v.intervenciones) === INTERVENCIONES / VOCES)).toBe(true);
  });

  it("filtra por voz y busca por texto", async () => {
    const porVoz = await cliente.rpc("leer_intervenciones_plaud", {
      p_meeting: reunion, p_interlocutor: "Interlocutor 3", p_limite: 5,
    });
    expect(porVoz.error).toBeNull();
    expect(porVoz.data!.every((s: { speaker_label: string }) => s.speaker_label === "Interlocutor 3")).toBe(true);
    expect(Number(porVoz.data![0].total)).toBe(INTERVENCIONES / VOCES);

    const porTexto = await cliente.rpc("leer_intervenciones_plaud", {
      p_meeting: reunion, p_buscar: "número 777.", p_limite: 10,
    });
    expect(porTexto.error).toBeNull();
    expect(porTexto.data).toHaveLength(1);
    expect(porTexto.data![0].ordinal).toBe(777);
  });

  it("devuelve el esquema temático para navegar la grabación", async () => {
    const { data, error } = await cliente.rpc("leer_esquema_plaud", { p_meeting: reunion });
    expect(error).toBeNull();
    expect(data).toHaveLength(3);
    expect(data![2]).toMatchObject({ ordinal: 3, title: "Tercer bloque temático" });
    expect(data![2].end_seconds).toBe(116 * 60 + 40);
  });

  it("el contenido no se alcanza por la API de datos", async () => {
    // Está en `acta_private`, que PostgREST no expone. Es lo que impide que la
    // conversación sobre la salud de menores sea legible por cualquier perfil.
    for (const tabla of [
      "plaud_recording_content",
      "plaud_transcript_segments",
      "plaud_outline_blocks",
    ]) {
      const { data, error } = await cliente.from(tabla).select("*").limit(1);
      expect(data ?? []).toEqual([]);
      expect(error).not.toBeNull();
    }
  });

  it("los metadatos sí se consultan, y no contienen nada sensible", async () => {
    const { data, error } = await cliente.from("plaud_recording_notes")
      .select("*").eq("id", notesId).single();
    expect(error).toBeNull();
    // Recuentos y huellas: permiten decir el alcance sin enseñar el contenido.
    expect(data!.segment_count).toBe(INTERVENCIONES);
    expect(data!.transcript_sha256).toBe(createHash("sha256").update(transcripcion).digest("hex"));
    expect(Object.keys(data!)).not.toContain("transcript_text");
    expect(Object.keys(data!)).not.toContain("summary_text");
  });

  it("conserva la huella del resumen y la del audio al que corresponde", async () => {
    const { data } = await admin.from("plaud_recording_notes")
      .select("summary_sha256,audio_sha256,outline_sha256").eq("id", notesId).single();
    expect(data!.summary_sha256).toBe(createHash("sha256").update(RESUMEN_FICTICIO).digest("hex"));
    expect(data!.outline_sha256).toBe(createHash("sha256").update(ESQUEMA_FICTICIO).digest("hex"));
    expect(data!.audio_sha256).toBe(audioSha);
  });

  it("el resumen se lee por la función autorizada", async () => {
    const { data, error } = await cliente.rpc("leer_resumen_plaud", { p_meeting: reunion });
    expect(error).toBeNull();
    expect(data).toBe(RESUMEN_FICTICIO);
  });

  it("un docente de otra institución no alcanza nada", async () => {
    const otros = fixtureIds();
    const ajena = await signedInClient(otros.email);
    await admin.from("institutions").insert({ id: otros.institution, name: "Otro centro" });
    await admin.from("profiles").insert({
      id: ajena.userId, full_name: "Docente ajena", email: otros.email,
      role: "teacher", institution_id: otros.institution,
    });

    for (const fn of ["leer_resumen_plaud", "leer_esquema_plaud", "leer_voces_plaud"]) {
      const { error } = await ajena.client.rpc(fn, { p_meeting: reunion });
      expect(error, fn).not.toBeNull();
    }
    const inter = await ajena.client.rpc("leer_intervenciones_plaud", { p_meeting: reunion });
    expect(inter.error).not.toBeNull();

    // Ni los metadatos, que son de otra institución.
    const meta = await ajena.client.from("plaud_recording_notes").select("id");
    expect(meta.data ?? []).toEqual([]);

    await admin.from("profiles").delete().eq("id", ajena.userId);
    await admin.from("institutions").delete().eq("id", otros.institution);
    await admin.auth.admin.deleteUser(ajena.userId).catch(() => undefined);
  });

  it("cada acceso al contenido confidencial queda auditado", async () => {
    const { data } = await admin.from("audit_logs")
      .select("action,actor_id").eq("meeting_id", reunion);
    const acciones = (data ?? []).map((e) => e.action);
    expect(acciones).toContain("plaud.summary_read");
    expect(acciones).toContain("plaud.transcript_read");
    expect(acciones).toContain("plaud.outline_read");
    expect(data!.every((e) => e.actor_id === actor || e.actor_id === null)).toBe(true);
  });

  it("no inunda la auditoría: una anotación por cuarto de hora y tipo", async () => {
    const antes = await admin.from("audit_logs").select("id")
      .eq("meeting_id", reunion).eq("action", "plaud.transcript_read");
    for (let i = 0; i < 5; i += 1) {
      await cliente.rpc("leer_intervenciones_plaud", { p_meeting: reunion, p_limite: 1 });
    }
    const despues = await admin.from("audit_logs").select("id")
      .eq("meeting_id", reunion).eq("action", "plaud.transcript_read");
    // Cinco consultas más y ninguna anotación nueva: la pantalla pagina 1396
    // intervenciones y anotar cada petición haría ilegible lo que importa.
    expect(despues.data!.length).toBe(antes.data!.length);
  });

  it("reimportar no duplica: actualiza la misma fila", async () => {
    const otra = await admin.from("plaud_recording_notes").insert({
      institution_id: ids.institution, meeting_id: reunion, teacher_id: actor,
      plaud_file_id: archivo, imported_by: actor,
    });
    expect(otra.error).not.toBeNull();
    expect(otra.error!.code).toBe("23505");

    const cuantas = await admin.from("plaud_recording_notes").select("id").eq("meeting_id", reunion);
    expect(cuantas.data).toHaveLength(1);
  });

  it("una reimportación parcial no borra las piezas que no trae", async () => {
    // Lo encontró la prueba de extremo a extremo: el agente pide cada pieza por
    // separado porque PLAUD puede tener unas y no otras, y una llamada sin el
    // resumen anulaba el que ya estaba guardado. Un nulo dice «no traigo esto»,
    // no «borra esto».
    const { error } = await admin.rpc("guardar_contenido_plaud", {
      p_notes: notesId, p_summary: null, p_transcript: transcripcion, p_outline: null,
      p_segments: [], p_blocks: [],
    });
    expect(error).toBeNull();

    const resumenSigue = await cliente.rpc("leer_resumen_plaud", { p_meeting: reunion });
    expect(resumenSigue.error).toBeNull();
    expect(resumenSigue.data).toBe(RESUMEN_FICTICIO);

    // Y una lista vacía ya no vacía lo guardado.
    const meta = await admin.from("plaud_recording_notes")
      .select("segment_count,outline_count").eq("id", notesId).single();
    expect(meta.data!.segment_count).toBe(INTERVENCIONES);
    expect(meta.data!.outline_count).toBe(3);
  });

  it("reimportar el contenido lo rehace entero, sin mezclar lo viejo con lo nuevo", async () => {
    const corta = transcripcionFicticia(7, 3);
    const inter = intervencionesDePlaud(corta);
    const { error } = await admin.rpc("guardar_contenido_plaud", {
      p_notes: notesId, p_summary: RESUMEN_FICTICIO, p_transcript: corta, p_outline: ESQUEMA_FICTICIO,
      p_segments: inter.map((i, n) => ({
        ordinal: n + 1, start_seconds: i.inicioSegundos, end_seconds: i.finSegundos,
        speaker_label: i.interlocutor, text: i.texto,
      })),
      // Un bloque, no una lista vacía: para encoger el esquema hay que
      // mandar el nuevo, porque una lista vacía ya significa «no traigo esto».
      p_blocks: [{ ordinal: 1, start_seconds: 0, end_seconds: 60, title: "Único bloque" }],
    });
    expect(error).toBeNull();

    const meta = await admin.from("plaud_recording_notes")
      .select("segment_count,speaker_count,outline_count").eq("id", notesId).single();
    expect(meta.data!.segment_count).toBe(7);
    expect(meta.data!.speaker_count).toBe(3);
    expect(meta.data!.outline_count).toBe(1);

    // Y se restituye el contenido completo para las pruebas siguientes.
    const todas = intervencionesDePlaud(transcripcion);
    await admin.rpc("guardar_contenido_plaud", {
      p_notes: notesId, p_summary: RESUMEN_FICTICIO, p_transcript: transcripcion,
      p_outline: ESQUEMA_FICTICIO,
      p_segments: todas.map((i, n) => ({
        ordinal: n + 1, start_seconds: i.inicioSegundos, end_seconds: i.finSegundos,
        speaker_label: i.interlocutor, text: i.texto,
      })),
      p_blocks: bloquesDelEsquema(ESQUEMA_FICTICIO).map((b, n) => ({
        ordinal: n + 1, start_seconds: b.inicioSegundos, end_seconds: b.finSegundos, title: b.titulo,
      })),
    });
  }, 120_000);

  it("los segmentos de Deepgram no se tocan: cada fuente conserva su procedencia", async () => {
    const deepgram = await admin.from("transcript_segments").select("id").eq("meeting_id", reunion);
    // No había ninguno y no apareció ninguno: importar PLAUD no escribe ahí.
    expect(deepgram.data).toEqual([]);
  });

  it("la correspondencia de voces la confirma la persona, y admite «no identificado»", async () => {
    const participante = participantes[0];

    const asignada = await cliente.rpc("asignar_voz_plaud", {
      p_meeting: reunion, p_speaker: "Interlocutor 1", p_participant: participante.id,
    });
    expect(asignada.error).toBeNull();

    // Diez voces y tres participantes: dejar una voz sin identificar es una
    // respuesta legítima, no un hueco que haya que rellenar.
    const sinIdentificar = await cliente.rpc("asignar_voz_plaud", {
      p_meeting: reunion, p_speaker: "Interlocutor 7", p_participant: null,
    });
    expect(sinIdentificar.error).toBeNull();

    const { data } = await cliente.from("plaud_speaker_map")
      .select("speaker_label,participant_id,confirmed_by").order("speaker_label");
    expect(data).toHaveLength(2);
    const uno = data!.find((v) => v.speaker_label === "Interlocutor 1")!;
    expect(uno.participant_id).toBe(participante.id);
    expect(uno.confirmed_by).toBe(actor);
    const siete = data!.find((v) => v.speaker_label === "Interlocutor 7")!;
    expect(siete.participant_id).toBeNull();
  });

  it("corregir una correspondencia la reemplaza, no la duplica", async () => {
    const segundo = participantes[1];
    const { error } = await cliente.rpc("asignar_voz_plaud", {
      p_meeting: reunion, p_speaker: "Interlocutor 1", p_participant: segundo.id,
    });
    expect(error).toBeNull();

    const { data } = await cliente.from("plaud_speaker_map")
      .select("participant_id").eq("speaker_label", "Interlocutor 1");
    expect(data).toHaveLength(1);
    expect(data![0].participant_id).toBe(segundo.id);
  });

  it("rechaza asignar una voz que no existe en la transcripción", async () => {
    const { error } = await cliente.rpc("asignar_voz_plaud", {
      p_meeting: reunion, p_speaker: "Interlocutor 99", p_participant: participantes[0].id,
    });
    expect(error).not.toBeNull();
  });

  it("rechaza asignar una voz a alguien de otra reunión", async () => {
    const ajeno = randomUUID();
    const { error } = await cliente.rpc("asignar_voz_plaud", {
      p_meeting: reunion, p_speaker: "Interlocutor 2", p_participant: ajeno,
    });
    expect(error).not.toBeNull();
  });

  it("la asignación de voces queda auditada con si hubo identificación", async () => {
    const { data } = await admin.from("audit_logs")
      .select("metadata_json").eq("meeting_id", reunion).eq("action", "plaud.speaker_assigned");
    expect(data!.length).toBeGreaterThanOrEqual(3);
    const sinIdentificar = data!.find(
      (e) => (e.metadata_json as Record<string, unknown>).speaker_label === "Interlocutor 7",
    );
    expect((sinIdentificar!.metadata_json as Record<string, unknown>).identificado).toBe(false);
  });
});
