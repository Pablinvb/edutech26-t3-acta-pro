import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { adminClient, cleanupFixture, fixtureIds, localStack, signedInClient, sqlScalar } from "./local-stack";
import { SupabaseRepository } from "@/lib/data/supabase-repository";
import { ACCEPTANCE_TEXT_VERSION, CONSENT_TEXT_VERSION } from "@/lib/consent";

import { generarBorrador } from "@/lib/anthropic/provider";
import { generateMinutesDocument } from "@/lib/documents/generate";
import { resetEnvCache } from "@/lib/env";
import type { Session } from "@/lib/session";

/**
 * El recorrido de una **reunión institucional** de principio a fin: rector,
 * vicerrector, coordinador y docente, sin estudiante y sin representante
 * legal, firmada a mano y con su PDF.
 *
 * ## Qué comprueba que no comprobaba nada antes
 *
 * Todo el banco anterior da por supuesto que una reunión tiene un estudiante y
 * un representante. Esta prueba existe para el caso contrario, que es el que la
 * dirección de un centro necesita: un consejo directivo no tiene estudiante, y
 * exigir uno obligaba a inventarse alumnos ficticios en el expediente.
 *
 * ## Qué es real aquí
 *
 * | Pieza | Real |
 * | --- | --- |
 * | Postgres: `create_institutional_meeting`, `sign_handwritten`, disparadores | **Sí** |
 * | RLS, privilegios y aislamiento institucional | **Sí** |
 * | El PDF, con su huella SHA-256 | **Sí** |
 * | El redactor del acta | No: el proveedor simulado, rotulado |
 * | Las personas | Ficticias, y se retiran al terminar |
 *
 * **No se consume crédito de ningún proveedor de IA.**
 */

const PERSONAS = [
  { name: "Rectora Ficticia Álvarez", position: "Rectora", department: "Rectorado", chair: true, secretary: false, required_signer: true },
  { name: "Vicerrector Ficticio Mora", position: "Vicerrector académico", department: "Vicerrectorado", chair: false, secretary: false, required_signer: false },
  { name: "Coordinador Ficticio Pérez", position: "Coordinador de nivel", department: "Coordinación", chair: false, secretary: false, required_signer: false },
  { name: "Docente Ficticia Salazar", position: "Docente secretaria", department: "Área de Lengua", chair: false, secretary: true, required_signer: true },
];

/**
 * Un PNG de 1×1 **válido**, que es la forma que exige la función de firma.
 *
 * Importa que sea válido de verdad y no solo que tenga la cabecera correcta: el
 * primer intento usó uno con el bloque `IDAT` corrupto, pasó la validación de
 * la base -que solo mira el prefijo- y colgó el renderizador del PDF durante
 * dos minutos con un `Z_DATA_ERROR` de zlib. Este se generó con su CRC.
 */
const TRAZO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC";

describe("reunión institucional, de la creación al PDF firmado", () => {
  const ids = fixtureIds();
  let admin: SupabaseClient;
  let repo: SupabaseRepository;
  let actor: string;
  let cliente: SupabaseClient;
  let sesion: Session;
  let reunion = "";
  let actaId = "";
  let rutaDelPdf = "";

  beforeAll(async () => {
    const pila = localStack();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", pila.apiUrl);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", pila.anonKey);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", pila.serviceKey);
    vi.stubEnv("DEMO_MODE", "false");
    // Proveedor simulado: el acta no la escribe ningún modelo y queda rotulada.
    vi.stubEnv("ACTA_MINUTES_PROVIDER", "simulado");
    resetEnvCache();

    admin = adminClient();
    const autenticada = await signedInClient(ids.email);
    actor = autenticada.userId;
    cliente = autenticada.client;
    repo = new SupabaseRepository(autenticada.client, admin);

    const debe = async (etiqueta: string, promesa: PromiseLike<{ error: unknown }>) => {
      const { error } = await promesa;
      if (error) throw new Error(`${etiqueta}: ${(error as { message?: string }).message}`);
    };

    await debe(
      "institución",
      admin.from("institutions").insert({
        id: ids.institution,
        name: "Unidad Educativa de pruebas institucionales",
        // La firma manuscrita está autorizada **por institución**: sin esta
        // marca, `sign_handwritten` se niega. Es lo que impide que cualquier
        // centro se salte la verificación por su cuenta.
        handwriting_authorized: true,
      }),
    );
    await debe(
      "perfil",
      admin.from("profiles").insert({
        id: actor,
        full_name: "Docente Ficticia Salazar",
        email: ids.email,
        role: "teacher",
        institution_id: ids.institution,
      }),
    );

    const perfil = await repo.getProfile(actor);
    const institucion = await repo.getInstitution(ids.institution);
    sesion = { profile: perfil!, institution: institucion!, mode: "supabase", repository: repo };
  }, 180_000);

  afterAll(async () => {
    if (rutaDelPdf) await admin.storage.from("acta-documents").remove([rutaDelPdf]);
    if (reunion) {
      // Las firmas y actas finalizadas no se borran desde la aplicación, a
      // propósito, así que la limpieza desactiva esas guardas: es el montaje de
      // la prueba, no una operación del producto.
      // Hay que desactivar **seis** guardas, y la lista dice algo bueno del
      // producto: las firmas manuscritas, los documentos y una reunión firmada
      // están protegidos contra borrado y modificación. En particular
      // `protect_handwritten_evidence` es lo que impide alterar una firma ya
      // recogida. Nada de esto se puede hacer desde la aplicación, a propósito.
      sqlScalar(
        "ALTER TABLE public.minutes DISABLE TRIGGER protect_finalized_minutes_trigger; " +
          "ALTER TABLE public.meeting_participants DISABLE TRIGGER lock_institutional_roster; " +
          "ALTER TABLE public.handwritten_signatures DISABLE TRIGGER protect_handwritten_evidence; " +
          "ALTER TABLE public.documents DISABLE TRIGGER protect_document_metadata_trigger; " +
          "ALTER TABLE public.signatures DISABLE TRIGGER protect_finalized_signatures_trigger; " +
          "ALTER TABLE public.meetings DISABLE TRIGGER protect_signed_meeting_details; " +
          `DELETE FROM public.handwritten_signatures WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.signatures WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.documents WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.minutes WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.transcript_segments WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meeting_participants WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.commitment_tracking WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.audit_logs WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meetings WHERE id='${reunion}'; ` +
          "ALTER TABLE public.minutes ENABLE TRIGGER protect_finalized_minutes_trigger; " +
          "ALTER TABLE public.meeting_participants ENABLE TRIGGER lock_institutional_roster; " +
          "ALTER TABLE public.handwritten_signatures ENABLE TRIGGER protect_handwritten_evidence; " +
          "ALTER TABLE public.documents ENABLE TRIGGER protect_document_metadata_trigger; " +
          "ALTER TABLE public.signatures ENABLE TRIGGER protect_finalized_signatures_trigger; " +
          "ALTER TABLE public.meetings ENABLE TRIGGER protect_signed_meeting_details; " +
          "SELECT 1",
      );
    }
    cleanupFixture(ids);
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("crea la reunión sin estudiante, con presidencia y secretaría", async () => {
    const conSesion = await cliente.rpc("create_institutional_meeting", {
      p_title: "Consejo directivo de noviembre",
      p_scheduled: new Date("2026-11-30T14:00:00.000Z").toISOString(),
      p_venue: "Sala de rectorado",
      p_reason: "Revisar el plan de mejora del segundo quimestre",
      p_agenda: "1. Lectura del acta anterior\n2. Plan de mejora\n3. Acuerdos",
      p_people: PERSONAS,
    });

    expect(conSesion.error).toBeNull();
    reunion = conSesion.data as string;
    expect(reunion).toMatch(/^[0-9a-f-]{36}$/);

    const fila = await admin
      .from("meetings")
      .select("meeting_kind,student_id,venue,agenda,status,title")
      .eq("id", reunion)
      .single();

    expect(fila.data!.meeting_kind).toBe("institutional");
    // Lo que esta prueba existe para demostrar: **sin estudiante**.
    expect(fila.data!.student_id).toBeNull();
    expect(fila.data!.venue).toBe("Sala de rectorado");
    expect(fila.data!.agenda).toContain("Plan de mejora");
    expect(fila.data!.status).toBe("ready");

    const gente = await admin
      .from("meeting_participants")
      .select("display_name,position_title,department,chair,secretary,required_signer")
      .eq("meeting_id", reunion);

    expect(gente.data).toHaveLength(4);
    expect(gente.data!.filter((p) => p.chair)).toHaveLength(1);
    expect(gente.data!.filter((p) => p.secretary)).toHaveLength(1);
    expect(gente.data!.filter((p) => p.required_signer)).toHaveLength(2);
    expect(gente.data!.find((p) => p.chair)!.display_name).toContain("Rectora");
    expect(gente.data!.find((p) => p.secretary)!.position_title).toBe("Docente secretaria");
  });

  it("exige una presidencia, una secretaría y al menos un firmante", async () => {
    const malas = [
      { caso: "sin presidencia", gente: PERSONAS.map((p) => ({ ...p, chair: false })) },
      { caso: "dos secretarías", gente: PERSONAS.map((p) => ({ ...p, secretary: true })) },
      { caso: "sin firmantes", gente: PERSONAS.map((p) => ({ ...p, required_signer: false })) },
      { caso: "una sola persona", gente: [PERSONAS[0]] },
    ];
    for (const { caso, gente } of malas) {
      const r = await cliente.rpc("create_institutional_meeting", {
        p_title: "Consejo que no debe crearse",
        p_scheduled: new Date().toISOString(),
        p_venue: null,
        p_reason: null,
        p_agenda: null,
        p_people: gente,
      });
      expect(r.error, `«${caso}» debería rechazarse`).not.toBeNull();
    }
  });

  it("registra el consentimiento de las cuatro personas", async () => {
    const gente = await repo.listParticipants(reunion);
    const guardadas = await repo.setConsent(
      reunion,
      gente.map((p) => ({ participant_id: p.id, consent_status: "granted" as const })),
      CONSENT_TEXT_VERSION,
    );
    expect(guardadas.every((p) => p.consent_status === "granted")).toBe(true);
  });

  it("incorpora la transcripción y asigna hablantes", async () => {
    await admin.from("meetings").update({ status: "recording" }).eq("id", reunion);
    await admin.from("meetings").update({ status: "processing" }).eq("id", reunion);

    const intervenciones = [
      ["Hablante 1", "Se abre la sesión del consejo directivo y se aprueba el orden del día."],
      ["Hablante 2", "El vicerrectorado presenta los resultados del plan de mejora."],
      ["Hablante 3", "La coordinación propone reforzar el acompañamiento en el área de Lengua."],
      ["Hablante 4", "Se acuerda presentar el informe de avance en la siguiente sesión."],
    ];
    let segundo = 0;
    const guardados = await repo.replaceSegments(
      reunion,
      intervenciones.map(([hablante, texto]) => {
        const fila = {
          speaker_label: hablante,
          start_seconds: segundo,
          end_seconds: segundo + 30,
          text: texto,
          confidence: 0.95,
          is_final: true,
        };
        segundo += 30;
        return fila;
      }),
    );
    expect(guardados).toHaveLength(4);

    const gente = await repo.listParticipants(reunion);
    const mapa: Record<string, string | null> = {};
    guardados.forEach((s, i) => {
      mapa[s.speaker_label] = gente[i]?.id ?? null;
    });
    const mapeados = await repo.setSpeakerMapping(reunion, mapa);
    expect(mapeados.filter((p) => p.speaker_label).length).toBeGreaterThan(0);
  });

  it("genera el acta con el proveedor simulado y la aprueba", async () => {
    const detalle = await repo.getMeetingDetail(reunion);
    // Esto es lo que antes no podía pasar: un detalle de reunión **sin
    // estudiante** que el repositorio devuelve igualmente.
    expect(detalle).not.toBeNull();
    expect(detalle!.student).toBeNull();

    const segmentos = await repo.listSegments(reunion);
    const hablantes = Object.fromEntries(
      detalle!.participants.filter((p) => p.speaker_label).map((p) => [p.speaker_label!, p.display_name]),
    );
    const borrador = await generarBorrador(detalle!, segmentos, hablantes);
    expect(borrador.proveedor).toBe("simulado");

    const acta = await repo.createMinutes({
      meeting_id: reunion,
      content: borrador.minutes,
      generator: "demo",
      model: borrador.model,
    });
    actaId = acta.id;
    await repo.updateMeeting(reunion, { status: "draft" });

    await repo.updateMinutes(actaId, { status: "approved", approved_at: new Date().toISOString() });
    await repo.updateMeeting(reunion, { status: "approved" });

    const aprobada = await repo.getMinutes(actaId);
    expect(aprobada!.status).toBe("approved");
  });

  it("firma a mano sin pedir código, correo ni contraseña", async () => {
    const gente = await repo.listParticipants(reunion);
    const firmantes = gente.filter((p) => p.required_signer);
    expect(firmantes).toHaveLength(2);

    const { error } = await cliente.rpc("sign_handwritten", {
      p_minutes: actaId,
      p_signatures: firmantes.map((p) => ({
        participant_id: p.id,
        signer_name: p.display_name,
        signature_path: TRAZO,
        accepted: true,
      })),
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    expect(error).toBeNull();

    const firmas = await admin
      .from("handwritten_signatures")
      .select("signer_name,signer_role,position_title,verification_method,signed_by")
      .eq("minutes_id", actaId);

    expect(firmas.data).toHaveLength(2);
    // El método queda declarado como lo que es. No se afirma verificación
    // electrónica de identidad en ningún sitio.
    expect(firmas.data!.every((f) => f.verification_method === "manuscrita_declarada")).toBe(true);
    // Quién operó la sesión se registra aparte de quién firma, que es la
    // distinción que importa en una firma presencial.
    expect(firmas.data!.every((f) => f.signed_by === actor)).toBe(true);
    expect(firmas.data!.map((f) => f.position_title).sort()).toEqual(["Docente secretaria", "Rectora"]);

    const reunionFirmada = await admin.from("meetings").select("status").eq("id", reunion).single();
    expect(reunionFirmada.data!.status).toBe("signed");
  });

  it("no admite una segunda firma de la misma persona", async () => {
    const gente = await repo.listParticipants(reunion);
    const firmantes = gente.filter((p) => p.required_signer);

    const { error } = await cliente.rpc("sign_handwritten", {
      p_minutes: actaId,
      p_signatures: firmantes.map((p) => ({
        participant_id: p.id,
        signer_name: p.display_name,
        signature_path: TRAZO,
        accepted: true,
      })),
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    // El acta ya está firmada y la reunión no está en `approved`: la función se
    // niega. Es lo que impide duplicar firmas con un segundo clic.
    expect(error).not.toBeNull();

    const firmas = await admin.from("handwritten_signatures").select("id").eq("minutes_id", actaId);
    expect(firmas.data).toHaveLength(2);
  });

  it("genera el PDF con los nombres y cargos, y conserva su huella", async () => {
    const detalle = await repo.getMeetingDetail(reunion);
    const acta = await repo.getMinutes(actaId);
    const firmas = await repo.listSignatures(actaId);
    // Las firmas que llegan al PDF incluyen las manuscritas: el repositorio
    // une `signatures` con `handwritten_signatures`.
    expect(firmas.length).toBeGreaterThanOrEqual(2);

    const documento = await generateMinutesDocument({
      repository: repo,
      institutionId: ids.institution,
      actorId: actor,
      record: acta!,
      detail: detalle!,
      signatures: firmas,
    });
    expect(documento.document.sha256).toMatch(/^[a-f0-9]{64}$/);
    rutaDelPdf = documento.document.storage_path;

    const descargado = await admin.storage.from("acta-documents").download(rutaDelPdf);
    expect(descargado.error).toBeNull();
    const bytes = new Uint8Array(await descargado.data!.arrayBuffer());

    // Es un PDF de verdad y su huella es la que se guardó: un documento que no
    // se puede volver a comprobar no sirve como evidencia.
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(documento.document.sha256);
    // `final` es lo que distingue el PDF definitivo de una vista previa, y en
    // una reunión institucional lo concede la firma manuscrita.
    expect(documento.document.kind).toBe("final");
  });

  it("la auditoría cuenta el recorrido y declara el método de firma", async () => {
    const auditoria = await repo.listAudit(reunion);
    const acciones = auditoria.map((a) => a.action);

    // `consent.recorded` lo anota la ruta HTTP de consentimiento, no el
    // repositorio, y esta prueba llama al repositorio: exigirlo aqui seria
    // comprobar algo que este camino no hace.
    for (const esperada of ["meeting.created", "minutes.signed", "document.generated"]) {
      expect(acciones, `falta ${esperada}`).toContain(esperada);
    }
    const firmado = auditoria.find((a) => a.action === "minutes.signed");
    expect(firmado!.metadata_json.method).toBe("manuscrita_declarada");
    expect(firmado!.metadata_json.count).toBe(2);
  });

  it("una reunión familiar sigue exigiendo su estudiante", async () => {
    // Compatibilidad: el camino anterior no se rompe. La restricción de la base
    // es la que lo sostiene, no una comprobación de la aplicación.
    const r = await admin.from("meetings").insert({
      id: randomUUID(),
      institution_id: ids.institution,
      teacher_id: actor,
      meeting_kind: "family",
      student_id: null,
      title: "Familiar sin estudiante, no debe entrar",
      status: "ready",
    });
    expect(r.error).not.toBeNull();
    expect(r.error!.message).toMatch(/meeting_kind_student/);
  });

  it("una reunión institucional no admite estudiante", async () => {
    const r = await admin.from("meetings").insert({
      id: randomUUID(),
      institution_id: ids.institution,
      teacher_id: actor,
      meeting_kind: "institutional",
      student_id: ids.student,
      title: "Institucional con estudiante, no debe entrar",
      status: "ready",
    });
    expect(r.error).not.toBeNull();
  });
});
