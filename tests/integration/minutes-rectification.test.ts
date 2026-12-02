import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateMinutesDocument } from "@/lib/documents/generate";
import { ACCEPTANCE_TEXT_VERSION, CONSENT_TEXT_VERSION } from "@/lib/consent";
import { SupabaseRepository } from "@/lib/data/supabase-repository";

import { adminClient, fixtureIds, signedInClient, sqlScalar } from "./local-stack";

/**
 * Rectificación y control de versiones de un acta firmada.
 *
 * ## El caso que se reproduce
 *
 * Es el real: un consejo directivo firma su acta y después advierte que faltan
 * dos personas que debían suscribirla. No se puede reescribir lo firmado —cinco
 * personas firmaron un documento con cinco nombres— y tampoco sirve abrir una
 * reunión distinta, que rompería la trazabilidad.
 *
 * Lo que se comprueba, y es el punto de todo:
 *
 * 1. La v1 sobrevive **bit a bit**: sus cinco firmas, su PDF y su SHA-256.
 * 2. La v2 tiene su propio listado de siete y sus propias firmas.
 * 3. Ninguna firma de la v1 se reutiliza en la v2.
 * 4. El contenido —acuerdos, compromisos, seguimiento— se conserva.
 * 5. Las protecciones que no se tocaron siguen en pie.
 */
// `create_institutional_meeting` espera `name` y `position`, no los nombres de
// columna. Es su contrato público y la prueba lo respeta tal cual.
const PRESENTES = [
  { name: "Rectora Ficticia Álvarez", position: "Rectora", department: "Rectorado", chair: true, secretary: false, required_signer: true },
  { name: "Vicerrector Ficticio Mora", position: "Vicerrector académico", department: "Vicerrectorado", chair: false, secretary: false, required_signer: true },
  { name: "Docente Ficticia Salazar", position: "Docente secretaria", department: "Área de Lengua", chair: false, secretary: true, required_signer: true },
];

const INCORPORADOS = [
  { display_name: "Jeffry Ficticio Ochoa", position_title: "Co-CEO", department: "Directivo Institucional", required_signer: true },
  { display_name: "Melisa Ficticia Noboa", position_title: "Administrativo", department: "Coordinadora de Marketing", required_signer: true },
];

/** PNG de 1×1 válido. Un IDAT corrupto cuelga el generador de PDF. */
const TRAZO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC";

const MOTIVO =
  "Se incorporan dos directivos que debían suscribir el acta y fueron omitidos en la convocatoria original.";

describe("rectificación de un acta firmada", () => {
  const ids = fixtureIds();
  let admin: SupabaseClient;
  let repo: SupabaseRepository;
  let cliente: SupabaseClient;
  let actor: string;
  let reunion = "";
  let actaV1 = "";
  let actaV2 = "";
  let shaV1 = "";
  let rutaPdfV1 = "";
  let rutaPdfV2 = "";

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

    await debe(
      "institución",
      admin.from("institutions").insert({
        id: ids.institution,
        name: "Unidad Educativa de rectificación",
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

    const creada = await cliente.rpc("create_institutional_meeting", {
      p_title: "Consejo directivo rectificable",
      p_scheduled: new Date("2026-11-13T20:00:00.000Z").toISOString(),
      p_venue: "Sala de rectorado",
      p_reason: "Seguimiento de actividades",
      p_agenda: "1. Lectura del acta anterior\n2. Acuerdos",
      p_people: PRESENTES,
    });
    if (creada.error) throw new Error("creación: " + creada.error.message);
    reunion = creada.data as string;

    // Consentimiento de los tres asistentes, por el camino de la base.
    await debe(
      "consentimiento",
      admin
        .from("meeting_participants")
        .update({
          consent_status: "granted",
          consent_at: new Date().toISOString(),
          consent_text_version: CONSENT_TEXT_VERSION,
        })
        .eq("meeting_id", reunion),
    );

    for (const estado of ["recording", "processing", "draft"]) {
      await debe(`estado ${estado}`, admin.from("meetings").update({ status: estado }).eq("id", reunion));
    }

    const v1 = await admin
      .from("minutes")
      .insert({
        meeting_id: reunion,
        version: 1,
        status: "approved",
        summary: "El consejo aprueba el plan de mejora.",
        agreements_json: [{ text: "Aprobar el plan de mejora del segundo quimestre" }],
        commitments_json: [{ text: "Entregar el cronograma", owner: "Vicerrectorado" }],
        follow_up_json: [{ text: "Revisión en enero" }],
        approved_at: new Date().toISOString(),
        generator: "demo",
      })
      .select("id")
      .single();
    if (v1.error) throw new Error("acta v1: " + v1.error.message);
    actaV1 = v1.data.id;
    await debe("aprobada", admin.from("meetings").update({ status: "approved" }).eq("id", reunion));

    // Firma de la v1 por el camino real.
    const { data: gente } = await admin
      .from("meeting_participants")
      .select("id,display_name,required_signer")
      .eq("meeting_id", reunion);
    const firmasV1 = (gente ?? [])
      .filter((p) => p.required_signer)
      .map((p) => ({ participant_id: p.id, signer_name: p.display_name, accepted: true, signature_path: TRAZO }));

    const firmado = await cliente.rpc("sign_handwritten", {
      p_minutes: actaV1,
      p_signatures: firmasV1,
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    if (firmado.error) throw new Error("firma v1: " + firmado.error.message);

    // PDF definitivo de la v1: es lo que la rectificación debe dejar intacto.
    const detalle = await repo.getMeetingDetail(reunion);
    const acta = await repo.getMinutes(actaV1);
    const firmas = await repo.listSignatures(actaV1);
    const doc = await generateMinutesDocument({
      repository: repo,
      institutionId: ids.institution,
      actorId: actor,
      record: acta!,
      detail: detalle!,
      signatures: firmas,
    });
    shaV1 = doc.document.sha256;
    rutaPdfV1 = doc.document.storage_path;
  }, 240_000);

  afterAll(async () => {
    for (const ruta of [rutaPdfV1, rutaPdfV2].filter(Boolean)) {
      await admin.storage.from("acta-documents").remove([ruta]);
    }
    if (reunion) {
      // Siete guardas, y la lista dice algo bueno del producto: un acta
      // sellada, sus firmas, su PDF y el listado de una versión firmada están
      // protegidos contra modificación y borrado. Nada de esto se puede hacer
      // desde la aplicación, a propósito; desactivarlas aquí es el desmontaje
      // de la prueba, no una operación del producto.
      const guardas: ReadonlyArray<readonly [string, string]> = [
        ["minutes", "protect_finalized_minutes_trigger"],
        ["meeting_participants", "lock_institutional_roster"],
        ["minutes_roster", "lock_sealed_roster"],
        ["handwritten_signatures", "protect_handwritten_evidence"],
        ["documents", "protect_document_metadata_trigger"],
        ["signatures", "protect_finalized_signatures_trigger"],
        ["meetings", "protect_signed_meeting_details"],
      ];
      sqlScalar(
        guardas.map(([t, g]) => `ALTER TABLE public.${t} DISABLE TRIGGER ${g}; `).join("") +
          `DELETE FROM public.handwritten_signatures WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.signatures WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.minutes_roster WHERE minutes_id IN (SELECT id FROM public.minutes WHERE meeting_id='${reunion}'); ` +
          `DELETE FROM public.documents WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.minutes WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.transcript_segments WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meeting_participants WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.audit_logs WHERE meeting_id='${reunion}'; ` +
          `DELETE FROM public.meetings WHERE id='${reunion}'; ` +
          guardas.map(([t, g]) => `ALTER TABLE public.${t} ENABLE TRIGGER ${g}; `).join("") +
          "SELECT 1",
      );
    }
    await admin.from("profiles").delete().eq("id", actor);
    await admin.from("institutions").delete().eq("id", ids.institution);
    await admin.auth.admin.deleteUser(actor).catch(() => undefined);
  }, 120_000);

  it("parte de un acta v1 firmada y sellada", async () => {
    const { data } = await admin.from("meetings").select("status").eq("id", reunion).single();
    expect(data!.status).toBe("signed");
    const firmas = await admin.from("handwritten_signatures").select("id").eq("minutes_id", actaV1);
    expect(firmas.data).toHaveLength(3);
    expect(shaV1).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rechaza rectificar un acta que no está sellada", async () => {
    // Un acta sin firmas se edita; llamarla rectificación llenaría el
    // historial de versiones de ruido.
    const otra = fixtureIds();
    const { error } = await cliente.rpc("create_minutes_rectification", {
      p_minutes: otra.minutes,
      p_reason: MOTIVO,
      p_additional: [],
    });
    expect(error).not.toBeNull();
  });

  it("exige un motivo de al menos diez caracteres", async () => {
    const { error } = await cliente.rpc("create_minutes_rectification", {
      p_minutes: actaV1,
      p_reason: "corto",
      p_additional: INCORPORADOS,
    });
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/motivo/i);
  });

  it("abre la v2 con los tres originales más los dos incorporados", async () => {
    const { data, error } = await cliente.rpc("create_minutes_rectification", {
      p_minutes: actaV1,
      p_reason: MOTIVO,
      p_additional: INCORPORADOS,
    });
    expect(error).toBeNull();
    actaV2 = data as string;

    const acta = await admin
      .from("minutes")
      .select("version,status,supersedes_minutes_id,rectification_reason,rectified_by,rectified_at")
      .eq("id", actaV2)
      .single();
    expect(acta.data!.version).toBe(2);
    expect(acta.data!.status).toBe("draft");
    expect(acta.data!.supersedes_minutes_id).toBe(actaV1);
    expect(acta.data!.rectification_reason).toBe(MOTIVO);
    expect(acta.data!.rectified_by).toBe(actor);
    expect(acta.data!.rectified_at).not.toBeNull();

    const listado = await admin
      .from("minutes_roster")
      .select("display_name,position_title,department,required_signer,source_participant_id,chair,secretary")
      .eq("minutes_id", actaV2)
      .order("display_name");
    expect(listado.data).toHaveLength(5);
    expect(listado.data!.every((r) => r.required_signer)).toBe(true);

    const jeffry = listado.data!.find((r) => r.display_name === "Jeffry Ficticio Ochoa")!;
    expect(jeffry.position_title).toBe("Co-CEO");
    expect(jeffry.department).toBe("Directivo Institucional");
    // Nulo = no estuvo en la sesión. Es lo que el PDF usa para distinguirlos.
    expect(jeffry.source_participant_id).toBeNull();

    const melisa = listado.data!.find((r) => r.display_name === "Melisa Ficticia Noboa")!;
    expect(melisa.position_title).toBe("Administrativo");
    expect(melisa.department).toBe("Coordinadora de Marketing");
    expect(melisa.source_participant_id).toBeNull();

    // Los tres asistentes conservan su vínculo y su papel.
    const rectora = listado.data!.find((r) => r.display_name === "Rectora Ficticia Álvarez")!;
    expect(rectora.source_participant_id).not.toBeNull();
    expect(rectora.chair).toBe(true);
    const secretaria = listado.data!.find((r) => r.display_name === "Docente Ficticia Salazar")!;
    expect(secretaria.secretary).toBe(true);

    const reunionAhora = await admin.from("meetings").select("status").eq("id", reunion).single();
    expect(reunionAhora.data!.status).toBe("rectifying");
  });

  it("conserva el contenido del acta original en la v2", async () => {
    const v1 = await admin.from("minutes").select("summary,agreements_json,commitments_json,follow_up_json").eq("id", actaV1).single();
    const v2 = await admin.from("minutes").select("summary,agreements_json,commitments_json,follow_up_json").eq("id", actaV2).single();
    expect(v2.data!.summary).toBe(v1.data!.summary);
    expect(v2.data!.agreements_json).toEqual(v1.data!.agreements_json);
    expect(v2.data!.commitments_json).toEqual(v1.data!.commitments_json);
    expect(v2.data!.follow_up_json).toEqual(v1.data!.follow_up_json);
  });

  it("es idempotente: repetir la apertura devuelve la misma v2", async () => {
    const otra = await cliente.rpc("create_minutes_rectification", {
      p_minutes: actaV1,
      p_reason: "Un motivo distinto que no debe crear una segunda versión.",
      p_additional: [],
    });
    expect(otra.error).toBeNull();
    expect(otra.data).toBe(actaV2);

    const cuantas = await admin.from("minutes").select("id").eq("meeting_id", reunion);
    expect(cuantas.data).toHaveLength(2);
  });

  it("la v1 sigue sellada: no se puede modificar ni borrar", async () => {
    const modificar = await admin.from("minutes").update({ summary: "reescritura indebida" }).eq("id", actaV1).select("id");
    expect(modificar.error).not.toBeNull();
    expect(modificar.error!.message).toMatch(/sellada/i);

    const borrar = await admin.from("minutes").delete().eq("id", actaV1).select("id");
    expect(borrar.error).not.toBeNull();

    const intacta = await admin.from("minutes").select("summary").eq("id", actaV1).single();
    expect(intacta.data!.summary).toBe("El consejo aprueba el plan de mejora.");
  });

  it("las tres firmas de la v1 siguen intactas e inmutables", async () => {
    const firmas = await admin.from("handwritten_signatures").select("id,signer_name,verification_method").eq("minutes_id", actaV1);
    expect(firmas.data).toHaveLength(3);
    expect(firmas.data!.every((f) => f.verification_method === "manuscrita_declarada")).toBe(true);

    const tocar = await admin.from("handwritten_signatures").update({ signer_name: "otro" }).eq("minutes_id", actaV1).select("id");
    expect(tocar.error).not.toBeNull();
  });

  it("añade una persona al listado, y repetirlo no la duplica", async () => {
    const persona = { display_name: "Asesor Ficticio Luna", position_title: "Asesor jurídico", required_signer: false };
    const primera = await cliente.rpc("add_rectification_participant", { p_minutes: actaV2, p_person: persona });
    expect(primera.error).toBeNull();
    const segunda = await cliente.rpc("add_rectification_participant", { p_minutes: actaV2, p_person: persona });
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe(primera.data);

    const listado = await admin.from("minutes_roster").select("id,required_signer").eq("minutes_id", actaV2);
    expect(listado.data).toHaveLength(6);
    // No se le asignó firma obligatoria: se pidió explícitamente que no.
    expect(listado.data!.filter((r) => r.required_signer)).toHaveLength(5);

    await admin.from("minutes_roster").delete().eq("id", primera.data as string);
  });

  it("no deja firmar la v2 mientras está en borrador", async () => {
    const listado = await admin.from("minutes_roster").select("id,display_name").eq("minutes_id", actaV2);
    const firmas = listado.data!.map((r) => ({ roster_id: r.id, signer_name: r.display_name, accepted: true, signature_path: TRAZO }));
    const { error } = await cliente.rpc("sign_rectification", {
      p_minutes: actaV2,
      p_signatures: firmas,
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    expect(error).not.toBeNull();
  });

  it("no da por firmada la rectificación con las firmas de la v1", async () => {
    const changed = await admin.from("meetings").update({status:"signed"}).eq("id",reunion);
    expect(changed.error?.code).toBe("23514");
    expect((await admin.from("meetings").select("status").eq("id",reunion).single()).data?.status).toBe("rectifying");
  });

  it("firma la v2 con los cinco, distinguiendo quién estuvo en la sesión", async () => {
    await admin.from("minutes").update({ status: "approved", approved_at: new Date().toISOString() }).eq("id", actaV2);

    const listado = await admin
      .from("minutes_roster")
      .select("id,display_name,source_participant_id")
      .eq("minutes_id", actaV2)
      .eq("required_signer", true);
    expect(listado.data).toHaveLength(5);

    const firmas = listado.data!.map((r) => ({
      roster_id: r.id,
      signer_name: r.display_name,
      accepted: true,
      signature_path: TRAZO,
    }));

    const { error } = await cliente.rpc("sign_rectification", {
      p_minutes: actaV2,
      p_signatures: firmas,
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    expect(error).toBeNull();

    const puestas = await admin
      .from("handwritten_signatures")
      .select("roster_id,participant_id,signer_name,verification_method")
      .eq("minutes_id", actaV2);
    expect(puestas.data).toHaveLength(5);
    // Firmas de la rectificación: cuelgan del listado versionado, no del de la
    // reunión. Eso es lo que impide reutilizar las de la v1.
    expect(puestas.data!.every((f) => f.roster_id !== null && f.participant_id === null)).toBe(true);
    expect(puestas.data!.every((f) => f.verification_method === "manuscrita_declarada")).toBe(true);

    const nombres = puestas.data!.map((f) => f.signer_name).sort();
    expect(nombres).toContain("Jeffry Ficticio Ochoa");
    expect(nombres).toContain("Melisa Ficticia Noboa");

    const reunionAhora = await admin.from("meetings").select("status").eq("id", reunion).single();
    expect(reunionAhora.data!.status).toBe("signed");
  });

  it("no reutiliza ninguna firma de la v1 en la v2", async () => {
    const v1 = await admin.from("handwritten_signatures").select("id").eq("minutes_id", actaV1);
    const v2 = await admin.from("handwritten_signatures").select("id").eq("minutes_id", actaV2);
    const compartidas = v1.data!.map((f) => f.id).filter((id) => v2.data!.some((g) => g.id === id));
    expect(compartidas).toEqual([]);
    expect(v1.data).toHaveLength(3);
    expect(v2.data).toHaveLength(5);
  });

  it("rechaza firmar la v2 por segunda vez", async () => {
    const listado = await admin.from("minutes_roster").select("id,display_name").eq("minutes_id", actaV2).eq("required_signer", true);
    const firmas = listado.data!.map((r) => ({ roster_id: r.id, signer_name: r.display_name, accepted: true, signature_path: TRAZO }));
    const { error } = await cliente.rpc("sign_rectification", {
      p_minutes: actaV2,
      p_signatures: firmas,
      p_version: ACCEPTANCE_TEXT_VERSION,
    });
    expect(error).not.toBeNull();
  });

  it("el listado de la v2 queda cerrado al sellarse", async () => {
    const { error } = await cliente.rpc("add_rectification_participant", {
      p_minutes: actaV2,
      p_person: { display_name: "Tardío Ficticio Pérez", required_signer: true },
    });
    expect(error).not.toBeNull();
  });

  it("no se puede desistir de una rectificación ya firmada", async () => {
    const { error } = await cliente.rpc("cancel_minutes_rectification", { p_minutes: actaV2 });
    expect(error).not.toBeNull();
    expect(error!.message).toMatch(/firmada/i);
  });

  it("emite el PDF de la v2 sin alterar el de la v1", async () => {
    const detalle = await repo.getMeetingDetail(reunion);
    const acta = await repo.getMinutes(actaV2);
    const firmas = await repo.listSignatures(actaV2);
    const doc = await generateMinutesDocument({
      repository: repo,
      institutionId: ids.institution,
      actorId: actor,
      record: acta!,
      detail: detalle!,
      signatures: firmas,
    });
    rutaPdfV2 = doc.document.storage_path;

    expect(doc.document.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(doc.document.version).toBe(2);
    // Distinto contenido, distinta huella: si coincidieran, una de las dos
    // versiones no sería la que dice ser.
    expect(doc.document.sha256).not.toBe(shaV1);

    // Y lo que de verdad importa: el PDF de la v1 sigue siendo el mismo
    // archivo, con la misma huella.
    const v1 = await admin.from("documents").select("sha256,storage_path").eq("minutes_id", actaV1).single();
    expect(v1.data!.sha256).toBe(shaV1);

    const descarga = await admin.storage.from("acta-documents").download(v1.data!.storage_path);
    const bytes = Buffer.from(await descarga.data!.arrayBuffer());
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(shaV1);
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");

    // Y el PDF de la v2 existe de verdad, con su huella registrada.
    const descargaV2 = await admin.storage.from("acta-documents").download(rutaPdfV2);
    const bytesV2 = Buffer.from(await descargaV2.data!.arrayBuffer());
    expect(createHash("sha256").update(bytesV2).digest("hex")).toBe(doc.document.sha256);
    expect(bytesV2.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(doc.document.kind).toBe("final");
  }, 180_000);

  it("la huella del PDF distingue a quien asistió de quien solo suscribe", async () => {
    // Si la asistencia no entrara en la huella, dos documentos que dicen cosas
    // distintas compartirían SHA-256 y la evidencia no valdría nada. Se
    // comprueba calculando la huella con la asistencia invertida.
    const { generationFingerprint } = await import("@/lib/pdf/render");
    const listado = await admin
      .from("minutes_roster")
      .select("display_name,position_title,department,chair,secretary,required_signer,source_participant_id")
      .eq("minutes_id", actaV2);

    const base = (presente: (n: string) => boolean) => ({
      minutesId: actaV2,
      documentTimestamp: "2026-11-30T00:00:00.000Z",
      version: 2,
      documentCode: "ACTA-PRUEBA-v2",
      approved: true,
      generator: "demo",
      model: null,
      content: { summary: "x", meeting_reason: null, topics: [], facts: [], agreements: [], commitments: [], follow_up: [], pending_items: [], contradictions: [], language_flags: [], review_warnings: [] },
      acceptedLanguageFlags: [],
      institution: { id: ids.institution, name: "x", address: null },
      meeting: { id: reunion, title: "x", reason: null, scheduled_at: null, started_at: null },
      student: null,
      participants: [],
      rectification: { supersedes: actaV1, reason: MOTIVO },
      roster: listado.data!.map((r) => ({
        display_name: r.display_name,
        position_title: r.position_title,
        department: r.department,
        chair: r.chair,
        secretary: r.secretary,
        required_signer: r.required_signer,
        presente: presente(r.display_name),
      })),
      signatures: [],
    });

    const real = generationFingerprint(base((n) => !n.startsWith("Jeffry") && !n.startsWith("Melisa")));
    const falseada = generationFingerprint(base(() => true));
    expect(real).not.toBe(falseada);
  });

  it("la auditoría registra motivo, responsable, fecha y diferencias", async () => {
    const { data } = await admin
      .from("audit_logs")
      .select("action,actor_id,metadata_json,created_at")
      .eq("meeting_id", reunion)
      .order("created_at");
    const acciones = (data ?? []).map((e) => e.action);
    expect(acciones).toContain("minutes.rectification_created");
    expect(acciones).toContain("minutes.rectification_signed");

    const apertura = data!.find((e) => e.action === "minutes.rectification_created")!;
    const meta = apertura.metadata_json as Record<string, unknown>;
    expect(apertura.actor_id).toBe(actor);
    expect(apertura.created_at).not.toBeNull();
    expect(meta.reason).toBe(MOTIVO);
    expect(meta.supersedes_minutes_id).toBe(actaV1);
    expect(meta.supersedes_version).toBe(1);
    expect(meta.roster_copied).toBe(3);
    expect(meta.roster_added).toBe(2);
    expect(meta.added_names).toEqual(["Jeffry Ficticio Ochoa", "Melisa Ficticia Noboa"]);

    const firma = data!.find((e) => e.action === "minutes.rectification_signed")!;
    const metaFirma = firma.metadata_json as Record<string, unknown>;
    expect(metaFirma.method).toBe("manuscrita_declarada");
    expect(metaFirma.count).toBe(5);
    // La distinción llega a la auditoría: tres estuvieron, dos suscriben.
    expect(metaFirma.presentes).toBe(3);
    expect(metaFirma.suscriben_rectificacion).toBe(2);
  });

  it("el listado de la reunión original nunca cambió", async () => {
    const { data } = await admin.from("meeting_participants").select("display_name").eq("meeting_id", reunion);
    expect(data).toHaveLength(3);
    const nombres = data!.map((p) => p.display_name).sort();
    expect(nombres).not.toContain("Jeffry Ficticio Ochoa");
    expect(nombres).not.toContain("Melisa Ficticia Noboa");
  });
});
