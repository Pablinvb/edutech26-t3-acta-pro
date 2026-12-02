import { createHash, randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { leerMontaje } from "./fixture";

/**
 * Recorrido PLAUD → Hablantes → Preparación → Acta, en el navegador.
 *
 * ## Qué se está comprobando de verdad
 *
 * Que los tres apartados funcionan con el contenido de PLAUD y que **ninguno
 * atribuye nada por su cuenta**. En la reunión real, Deepgram atribuyó 134
 * minutos a una sola voz entre nueve personas; PLAUD distinguió diez voces en
 * 1396 intervenciones. Esta prueba monta ese escenario a escala —más voces que
 * participantes— y comprueba que la pantalla lo señala en lugar de repartirlas
 * para que cuadre.
 *
 * El contenido es inventado. Los datos de salud reales no entran en el
 * repositorio ni como dato de prueba.
 */

/** Más voces que participantes, a propósito: es el caso incómodo. */
const VOCES = 4;
const INTERVENCIONES = 40;

function transcripcionFicticia(): string {
  const lineas = ["", "Transcript: Reunión ficticia", ""];
  for (let i = 0; i < INTERVENCIONES; i += 1) {
    const inicio = i * 7;
    const marca = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    lineas.push(
      `[${marca(inicio)} - ${marca(inicio + 6)}] Interlocutor ${(i % VOCES) + 1}: ` +
        `Intervención ${i + 1} sobre el plan lector.`,
    );
  }
  return lineas.join("\n");
}

const ESQUEMA = [
  "",
  "[00:00 - 02:20] Apertura y orden del día",
  "[02:21 - 04:40] Plan lector",
].join("\n");

const RESUMEN = `**Una reunión de coordinación** revisó el plan lector y el calendario.

## Plan lector

Se programó la revisión del plan lector.

- Informe pendiente de cada sede.

## Calendario

Se trataron las fechas de diciembre.

## Tareas pendientes

**@dirección (equipo directivo)**

- Confirmar las fechas de evaluación.
`;

test("los tres apartados de Hablantes con contenido de PLAUD, sin atribuciones inventadas", async ({
  page,
  request,
  baseURL,
}) => {
  const d = leerMontaje();
  const db = createClient(d.apiUrl, d.serviceKey, { auth: { persistSession: false } });
  const auth = createClient(d.apiUrl, d.anonKey, { auth: { persistSession: false } });
  const { data: sesion } = await auth.auth.signInWithPassword({
    email: d.correo,
    password: d.contrasena,
  });
  const token = sesion!.session!.access_token;
  const headers = { Authorization: "Bearer " + token };

  // Una reunión institucional con tres participantes: dos firmantes y una
  // invitada que no firma.
  const reunion = randomUUID();
  expect(
    (
      await db.from("meetings").insert({
        id: reunion,
        institution_id: d.institucion,
        teacher_id: d.docenteId,
        student_id: null,
        meeting_kind: "institutional",
        title: "Consejo directivo (E2E PLAUD)",
        venue: "Sala de rectorado",
        agenda: "1. Plan lector. 2. Calendario.",
        status: "ready",
      })
    ).error,
  ).toBeNull();

  const gente = [
    { display_name: "Rectora E2E", position_title: "Rector", chair: true, secretary: false, required_signer: true },
    { display_name: "Vicerrectora E2E", position_title: "Vicerrector", chair: false, secretary: true, required_signer: true },
    { display_name: "Invitada E2E", position_title: "Invitado", chair: false, secretary: false, required_signer: false },
  ];
  expect(
    (
      await db.from("meeting_participants").insert(
        gente.map((p) => ({
          meeting_id: reunion,
          participant_type: "other",
          consent_status: "granted",
          consent_at: new Date().toISOString(),
          consent_text_version: "e2e",
          ...p,
        })),
      )
    ).error,
  ).toBeNull();

  // Un segmento de Deepgram, para comprobar después que sigue intacto.
  expect(
    (
      await db.from("transcript_segments").insert({
        id: reunion + "-seg-01",
        meeting_id: reunion,
        speaker_label: "speaker_0",
        start_seconds: 0,
        end_seconds: 280,
        text: "Bloque único de Deepgram: diarización insuficiente.",
      })
    ).error,
  ).toBeNull();

  for (const estado of ["recording", "processing"]) {
    expect((await db.from("meetings").update({ status: estado }).eq("id", reunion)).error).toBeNull();
  }

  const transcripcion = transcripcionFicticia();
  const archivo = "f_" + randomUUID().replaceAll("-", "");

  // La importación, por la ruta real del agente.
  const importada = await request.post("/api/plaud/notes", {
    headers,
    data: {
      meetingId: reunion,
      fileId: archivo,
      title: "Reunión ficticia",
      durationSeconds: 300,
      summaryText: RESUMEN,
      transcriptText: transcripcion,
      outlineText: ESQUEMA,
    },
  });
  expect(importada.status()).toBe(201);
  const resultado = await importada.json();
  expect(resultado.intervenciones).toBe(INTERVENCIONES);
  expect(resultado.voces).toHaveLength(VOCES);

  // Reimportar no duplica.
  const otra = await request.post("/api/plaud/notes", {
    headers,
    data: { meetingId: reunion, fileId: archivo, transcriptText: transcripcion },
  });
  expect(otra.status()).toBe(201);
  const cuantas = await db.from("plaud_recording_notes").select("id").eq("meeting_id", reunion);
  expect(cuantas.data).toHaveLength(1);

  // --- Navegador ---
  await page.goto("/login");
  await page.getByLabel("Correo institucional").fill(d.correo);
  await page.getByLabel("Contraseña").fill(d.contrasena);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.getByRole("heading", { name: /evidencia institucional/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(/\/(dashboard|meetings)/, { timeout: 30_000 });

  await page.goto(`/meetings/${reunion}/speakers`);

  // Apartado A: las tres pestañas existen y la primera está activa.
  await expect(page.getByRole("button", { name: /A · Intervenciones y hablantes/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /B · Resumen de PLAUD/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /C · Preparación del acta/ })).toBeVisible();

  // El desajuste se señala, no se resuelve: cuatro voces y tres participantes.
  await expect(page.getByText(/Hay más voces que personas registradas/)).toBeVisible();
  // El recuento aparece en el aviso y en la descripción de la tarjeta: basta con
  // comprobar que se dice, no en cuántos sitios.
  await expect(page.getByText(new RegExp(`${VOCES} voces`)).first()).toBeVisible();

  // Las intervenciones se cargan y se ven con su marca de tiempo.
  await expect(page.getByText("Intervención 1 sobre el plan lector.")).toBeVisible({ timeout: 20_000 });

  // Antes de asignar, la voz se muestra por su etiqueta: no se presupone nadie.
  await expect(page.getByText("Interlocutor 1", { exact: false }).first()).toBeVisible();

  // Búsqueda por texto.
  await page.getByLabel(/Buscar en las intervenciones/).fill("Intervención 17 ");
  await expect(page.getByText("Intervención 17 sobre el plan lector.")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel(/Buscar en las intervenciones/).fill("");

  // Filtro por voz.
  await page.getByLabel(/Filtrar por voz/).selectOption("Interlocutor 2");
  await expect(page.getByText("Intervención 2 sobre el plan lector.")).toBeVisible({ timeout: 20_000 });
  await page.getByLabel(/Filtrar por voz/).selectOption("");

  // Correspondencia: una voz a una persona, y otra sin identificar.
  const participantes = await db
    .from("meeting_participants")
    .select("id,display_name")
    .eq("meeting_id", reunion);
  const rectora = participantes.data!.find((p) => p.display_name === "Rectora E2E")!;

  await page.getByLabel(/Persona que corresponde a Interlocutor 1/).selectOption(rectora.id);
  await expect(page.getByText(/Interlocutor 1 queda asignado/)).toBeVisible({ timeout: 20_000 });

  await page.getByLabel(/Persona que corresponde a Interlocutor 4/).selectOption("__sin_identificar__");
  await expect(page.getByText(/Interlocutor 4 queda como hablante no identificado/)).toBeVisible({
    timeout: 20_000,
  });

  // Y queda guardado como tal: nulo significa «no identificado», no un hueco.
  const mapa = await db
    .from("plaud_speaker_map")
    .select("speaker_label,participant_id")
    .order("speaker_label");
  expect(mapa.data).toHaveLength(2);
  expect(mapa.data!.find((m) => m.speaker_label === "Interlocutor 1")!.participant_id).toBe(rectora.id);
  expect(mapa.data!.find((m) => m.speaker_label === "Interlocutor 4")!.participant_id).toBeNull();

  // Apartado B: el resumen, con su aviso de confidencialidad.
  await page.getByRole("button", { name: /B · Resumen de PLAUD/ }).click();
  await expect(page.getByText(/su consulta queda registrada/i)).toBeVisible();
  await expect(page.getByText("Plan lector", { exact: false }).first()).toBeVisible();
  // Los responsables del resumen se presentan como colectivos, no como personas.
  await expect(page.getByText(/Los responsables aquí son colectivos/)).toBeVisible();
  await expect(page.getByText("dirección (equipo directivo)")).toBeVisible();
  await expect(page.getByText(/Pendiente de asignación nominal/).first()).toBeVisible();
  // Y el esquema con sus marcas de tiempo.
  await expect(page.getByText("Apertura y orden del día")).toBeVisible();

  // Apartado C: la preparación, precargada desde el resumen.
  await page.getByRole("button", { name: /C · Preparación del acta/ }).click();
  await expect(page.getByText(/Desde el resumen de PLAUD/)).toBeVisible();
  await expect(page.getByText(/No consume crédito de ningún proveedor/)).toBeVisible();

  const sintesis = page.getByLabel(/Síntesis de la reunión/);
  await expect(sintesis).not.toHaveValue("");

  // El compromiso precargado llega con responsable y fecha **pendientes**.
  await expect(page.getByText(/Hay compromisos sin responsable o sin fecha/)).toBeVisible();
  await expect(page.getByLabel(/^Responsable$/).first()).toHaveValue("dirección (equipo directivo)");

  await page.getByRole("button", { name: /Guardar el borrador y continuar al acta/ }).click();
  await expect(page).toHaveURL(new RegExp(`/meetings/${reunion}/minutes`), { timeout: 40_000 });

  // El acta nació con la procedencia correcta y **sin ninguna llamada pagada**.
  const acta = await db
    .from("minutes")
    .select("id,version,status,generator,model")
    .eq("meeting_id", reunion)
    .single();
  expect(acta.data!.generator).toBe("resumen_plaud");
  expect(acta.data!.model).toBeNull();
  expect(acta.data!.status).toBe("draft");

  const procedencia = await db
    .from("minutes_provenance")
    .select("source_kind,source_plaud_file_id,source_text,source_text_sha256,authored_by")
    .eq("minutes_id", acta.data!.id)
    .single();
  expect(procedencia.data!.source_kind).toBe("resumen_plaud");
  expect(procedencia.data!.authored_by).toBe(d.docenteId);
  expect(procedencia.data!.source_text_sha256).toBe(
    createHash("sha256").update(procedencia.data!.source_text as string).digest("hex"),
  );

  // Los compromisos conservan el responsable literal y su estado pendiente:
  // «dirección» no se convirtió en una persona ni «jueves» en una fecha.
  const contenido = await db
    .from("minutes")
    .select("commitments_json")
    .eq("id", acta.data!.id)
    .single();
  const compromisos = contenido.data!.commitments_json as {
    responsible: string | null;
    responsible_status: string;
    due_date: string | null;
    due_date_status: string;
  }[];
  expect(compromisos.length).toBeGreaterThan(0);
  expect(compromisos[0].responsible).toBe("dirección (equipo directivo)");
  expect(compromisos[0].responsible_status).toBe("pendiente_de_asignacion");
  expect(compromisos[0].due_date).toBeNull();
  expect(compromisos[0].due_date_status).toBe("pendiente_de_confirmar");

  // El PDF declarará el origen, y el acta no afirma ningún hecho atribuido.
  const facts = await db.from("minutes").select("facts_json").eq("id", acta.data!.id).single();
  expect(facts.data!.facts_json).toEqual([]);

  // El segmento de Deepgram sigue exactamente donde estaba.
  const deepgram = await db.from("transcript_segments").select("id,text").eq("meeting_id", reunion);
  expect(deepgram.data).toHaveLength(1);
  expect(deepgram.data![0].text).toContain("diarización insuficiente");

  // Y el acceso al contenido confidencial quedó auditado.
  const auditoria = await db
    .from("audit_logs")
    .select("action")
    .eq("meeting_id", reunion);
  const acciones = (auditoria.data ?? []).map((e) => e.action);
  expect(acciones).toContain("plaud.notes_imported");
  expect(acciones).toContain("plaud.speaker_assigned");
  expect(acciones).toContain("minutes.created_from_source");

  // Limpieza de lo que esta prueba creó.
  void baseURL;
  const sql = (texto: string) => db.rpc("exec", { sql: texto }).then(() => undefined, () => undefined);
  void sql;
  await db.from("plaud_speaker_map").delete().eq("notes_id", resultado.notesId);
  await db.from("plaud_recording_notes").delete().eq("meeting_id", reunion);
});
