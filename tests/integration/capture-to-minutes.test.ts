import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { adminClient, cleanupFixture, fixtureIds, localStack, signedInClient } from "./local-stack";
import { SupabaseRepository } from "@/lib/data/supabase-repository";
import { CONSENT_TEXT_VERSION } from "@/lib/consent";
import { dispatchToken } from "@/lib/anthropic/jobs";
import { resetEnvCache } from "@/lib/env";
import { BUCKET_AUDIO } from "@/lib/capture/repository";
import type { Session } from "@/lib/session";

/**
 * El recorrido integral de una captura con dispositivo externo, de principio a
 * fin, **invocando los manejadores HTTP reales**.
 *
 * Los doce pasos que cubre:
 *
 *  1. Crear la reunión         7. Normalizar segmentos
 *  2. Elegir la fuente PLAUD   8. Identificar hablantes
 *  3. Crear la sesión          9. Generar el acta (proveedor simulado)
 *  4. Transferir el audio     10. Revisar el acta
 *  5. Verificar su integridad 11. Generar la vista previa del PDF
 *  6. Transcribir (simulado)  12. Comprobar persistencia y auditoría
 *
 * ## Qué es real aquí y qué no
 *
 * | Pieza | Real |
 * | --- | --- |
 * | Los manejadores de ruta, con su autenticación y sus validaciones | **Sí** |
 * | Postgres: disparadores, índices, RLS, `claim_generation` | **Sí** |
 * | El almacenamiento privado y la subida del audio | **Sí** |
 * | La cola de generación y el manejador en segundo plano | **Sí** |
 * | El PDF, con su huella y su idempotencia | **Sí** |
 * | El audio | No: bytes inventados |
 * | El proveedor de transcripción | No: el simulado, rotulado |
 * | El redactor del acta | No: el simulado, rotulado |
 * | El dispositivo PLAUD | **No existe, y no se simula ninguno** |
 *
 * Lo único que se sustituye del servidor es la lectura de la cookie de sesión,
 * que pertenece a Next y no a lo que aquí se quiere comprobar.
 *
 * **Nada de esto demuestra que un PLAUD funcione.** Demuestra que la mitad que
 * vive en ACTA PRO hace lo que dice, que es todo lo comprobable sin el aparato.
 */

const estado = vi.hoisted(() => ({ session: null as Session | null }));

vi.mock("@/lib/session", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/session")>();
  return {
    ...original,
    requireApiSession: async () => {
      if (!estado.session) throw new original.UnauthorizedError();
      return estado.session;
    },
  };
});

const { POST: abrirCaptura } = await import("@/app/api/capture/sessions/route");
const { GET: verCaptura, DELETE: cancelarCaptura } = await import(
  "@/app/api/capture/sessions/[id]/route"
);
const { POST: vincularDispositivo } = await import("@/app/api/capture/sessions/[id]/device/route");
const { POST: grabacion } = await import("@/app/api/capture/sessions/[id]/recording/route");
const { POST: pedirDestino, PATCH: confirmarAudio } = await import(
  "@/app/api/capture/sessions/[id]/audio/route"
);
const { POST: pedirTranscripcion } = await import(
  "@/app/api/capture/sessions/[id]/transcription/route"
);
const { POST: entregarSegmentos } = await import("@/app/api/capture/sessions/[id]/segments/route");
const { POST: generarActa } = await import("@/app/api/minutes/generate/route");
const { GET: estadoDeGeneracion } = await import("@/app/api/minutes/generate/status/route");
const { POST: aprobarActa } = await import("@/app/api/minutes/[id]/approve/route");
const { POST: generarPdf } = await import("@/app/api/documents/[minutesId]/pdf/route");
const { default: manejadorDeFondo } = await import("../../netlify/functions/minutes-background");

const params = <T extends object>(valor: T) => ({ params: Promise.resolve(valor) });

function peticion(cuerpo?: unknown, metodo = "POST") {
  return new Request("http://local/prueba", {
    method: metodo,
    ...(cuerpo === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }),
  });
}

/** Unos bytes con cabecera de WAV, para que el bucket los admita. */
function audioFicticio(): Uint8Array {
  const bytes = new Uint8Array(4096);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8);
  for (let i = 44; i < bytes.length; i += 1) bytes[i] = (i * 7) % 251;
  return bytes;
}

describe("recorrido integral de captura hasta el acta y el PDF", () => {
  const ids = fixtureIds();
  const ajenos = fixtureIds();
  let admin: SupabaseClient;
  let repo: SupabaseRepository;
  let actor: string;
  let sesionAjena: Session;
  let representante: string;
  let rutaDelPdf = "";

  beforeAll(async () => {
    const pila = localStack();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", pila.apiUrl);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", pila.anonKey);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", pila.serviceKey);
    vi.stubEnv("DEMO_MODE", "false");
    // El proveedor simulado. Con base local, las guardas lo permiten; contra una
    // base remota se negaría, que es lo que se quiere.
    vi.stubEnv("ACTA_MINUTES_PROVIDER", "simulado");
    // El ejecutor local del trabajo en segundo plano, que es lo que la
    // aplicacion le dira al cliente que use cuando no hay Netlify.
    vi.stubEnv("ACTA_LOCAL_JOB_RUNNER", "true");
    resetEnvCache();

    admin = adminClient();
    const autenticada = await signedInClient(ids.email);
    actor = autenticada.userId;
    repo = new SupabaseRepository(autenticada.client, admin);

    const debe = async (etiqueta: string, promesa: PromiseLike<{ error: unknown }>) => {
      const { error } = await promesa;
      if (error) throw new Error(`${etiqueta}: ${(error as { message?: string }).message}`);
    };

    // Paso 1: la reunión nace en `ready`, que es donde la deja la aplicación
    // tras confirmar participantes. No se salta ningún estado.
    await debe("institución", admin.from("institutions").insert({ id: ids.institution, name: "Centro de integración" }));
    await debe(
      "perfil",
      admin.from("profiles").insert({
        id: actor,
        full_name: "Docente de integración",
        email: ids.email,
        role: "teacher",
        institution_id: ids.institution,
      }),
    );
    await debe(
      "estudiante",
      admin.from("students").insert({
        id: ids.student,
        institution_id: ids.institution,
        full_name: "Alumna Ficticia Ejemplo",
        grade: "8vo",
        section: "B",
      }),
    );
    representante = randomUUID();
    await debe(
      "representante",
      admin.from("representatives").insert({
        id: representante,
        full_name: "Madre Ficticia Ejemplo",
        email: `madre-${representante}@test.invalid`,
      }),
    );
    await debe(
      "vínculo",
      admin
        .from("student_representatives")
        .insert({ student_id: ids.student, representative_id: representante, relationship: "madre" }),
    );
    await debe(
      "reunión",
      admin.from("meetings").insert({
        id: ids.meeting,
        institution_id: ids.institution,
        teacher_id: actor,
        student_id: ids.student,
        title: "Seguimiento del segundo quimestre",
        status: "ready",
      }),
    );

    // Participantes con consentimiento: es condición para grabar, igual que con
    // el micrófono. La fuente de captura no la relaja.
    const participantes = await repo.replaceParticipants(ids.meeting, [
      { participant_type: "teacher", participant_ref_id: actor, display_name: "Docente de integración" },
      { participant_type: "representative", participant_ref_id: representante, display_name: "Madre Ficticia Ejemplo" },
    ]);
    await repo.setConsent(
      ids.meeting,
      participantes.map((p) => ({ participant_id: p.id, consent_status: "granted" as const })),
      CONSENT_TEXT_VERSION,
    );

    const perfil = await repo.getProfile(actor);
    const institucion = await repo.getInstitution(ids.institution);
    estado.session = { profile: perfil!, institution: institucion!, mode: "supabase", repository: repo };

    // Una segunda institución, para comprobar el aislamiento de verdad.
    const otra = await signedInClient(ajenos.email);
    await debe("institución ajena", admin.from("institutions").insert({ id: ajenos.institution, name: "Otro centro" }));
    await debe(
      "perfil ajeno",
      admin.from("profiles").insert({
        id: otra.userId,
        full_name: "Docente de otro centro",
        email: ajenos.email,
        role: "teacher",
        institution_id: ajenos.institution,
      }),
    );
    // El perfil y la institucion ajenos se leen con el **cliente de
    // servicio**: con el cliente de la primera docente, RLS los oculta y
    // volvian nulos, de modo que la sesion quedaba sin perfil y la ruta
    // respondia 500 por un TypeError en lugar del 404 que se queria probar.
    const repoAjeno = new SupabaseRepository(otra.client, admin);
    const repoServicio = new SupabaseRepository(admin, admin);
    const perfilAjeno = await repoServicio.getProfile(otra.userId);
    const institucionAjena = await repoServicio.getInstitution(ajenos.institution);
    if (!perfilAjeno || !institucionAjena) throw new Error("no se pudo montar la sesion ajena");
    sesionAjena = {
      profile: perfilAjeno,
      institution: institucionAjena,
      mode: "supabase",
      repository: repoAjeno,
    };
  }, 180_000);

  afterAll(async () => {
    if (rutaDelPdf) await admin.storage.from("acta-documents").remove([rutaDelPdf]);
    cleanupFixture(ids);
    cleanupFixture(ajenos);
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  let sesionDeCaptura = "";
  let actaId = "";

  it("pasos 2 y 3: elegir PLAUD y abrir la sesión de captura", async () => {
    const respuesta = await abrirCaptura(
      peticion({ meetingId: ids.meeting, source: "plaud", idempotencyKey: `integral-${randomUUID()}` }),
    );
    expect(respuesta.status).toBe(201);
    const cuerpo = await respuesta.json();
    sesionDeCaptura = cuerpo.session.id;
    expect(cuerpo.session.state).toBe("disconnected");
    expect(cuerpo.creada).toBe(true);
  });

  it("vincular el dispositivo se niega, y dice cuál de los bloqueos es", async () => {
    const respuesta = await vincularDispositivo(
      // El prefijo del aparato que tenemos a mano.
      peticion({ prefijoSerie: "880" }),
      params({ id: sesionDeCaptura }),
    );

    // 409 y no 400: la petición es correcta, lo que no se puede es cumplirla.
    expect(respuesta.status).toBe(409);
    const cuerpo = await respuesta.json();
    expect(cuerpo.motivo).toBe("prefijo-sin-documentar");
    expect(cuerpo.error).toMatch(/no aparece en la tabla/);
  });

  it("sin dispositivo vinculado, PLAUD no puede empezar a grabar", async () => {
    const respuesta = await grabacion(peticion({ action: "start" }), params({ id: sesionDeCaptura }));

    // Si este atajo existiera, una captura con PLAUD podría grabar sin que nadie
    // haya visto el aparato, que es exactamente lo que no debe pasar.
    expect(respuesta.status).toBe(409);
    expect((await respuesta.json()).error).toMatch(/dispositivo PLAUD vinculado/);
  });

  it("pasos 4 y 5: transferir el audio y verificar su integridad", async () => {
    // Sin dispositivo no se puede grabar con PLAUD, así que el recorrido sigue
    // por la fuente que sí está disponible. Se dice en lugar de disfrazarlo.
    await cancelarCaptura(peticion(undefined, "DELETE"), params({ id: sesionDeCaptura }));
    const abierta = await abrirCaptura(
      peticion({ meetingId: ids.meeting, source: "archivo", idempotencyKey: `archivo-${randomUUID()}` }),
    );
    sesionDeCaptura = (await abierta.json()).session.id;

    expect((await grabacion(peticion({ action: "start" }), params({ id: sesionDeCaptura }))).status).toBe(200);
    expect(
      (await grabacion(peticion({ action: "stop", duracionSegundos: 1500 }), params({ id: sesionDeCaptura }))).status,
    ).toBe(200);

    const destino = await pedirDestino(peticion(), params({ id: sesionDeCaptura }));
    expect(destino.status).toBe(200);
    const { path, token, bucket } = await destino.json();
    expect(bucket).toBe(BUCKET_AUDIO);

    const bytes = audioFicticio();
    const subida = await admin.storage
      .from(BUCKET_AUDIO)
      .uploadToSignedUrl(path, token, bytes, { contentType: "audio/wav" });
    expect(subida.error).toBeNull();

    // Declarar más bytes de los que hay se detecta: una transferencia a medias
    // produciría un acta incompleta sin que nadie se diera cuenta.
    const mentira = await confirmarAudio(
      peticion({ bytes: bytes.byteLength + 1000, sha256: "a".repeat(64) }),
      params({ id: sesionDeCaptura }),
    );
    expect(mentira.status).toBe(409);
    expect((await mentira.json()).error).toMatch(/quedó incompleta/);

    const huella = createHash("sha256").update(bytes).digest("hex");
    const confirmada = await confirmarAudio(
      peticion({ bytes: bytes.byteLength, sha256: huella }),
      params({ id: sesionDeCaptura }),
    );
    expect(confirmada.status).toBe(200);
    const sesion = (await confirmada.json()).session;
    expect(sesion.state).toBe("transcribing");
    expect(sesion.audio_sha256).toBe(huella);
  });

  it("una respuesta de proveedor que no encaja falla diciendo qué claves llegaron", async () => {
    const respuesta = await entregarSegmentos(
      // Forma inventada, que es justamente lo que puede pasar: PLAUD no publica
      // el esquema de su respuesta.
      peticion({ respuesta: { resultado: "ok", frases: [{ desde: 0, hasta: 1, dicho: "hola" }] } }),
      params({ id: sesionDeCaptura }),
    );

    expect(respuesta.status).toBe(502);
    const error = (await respuesta.json()).error as string;
    // Nombra las claves recibidas, nunca su contenido: puede llevar lo que se
    // dijo en la reunión.
    expect(error).toMatch(/Claves recibidas: resultado, frases/);
    expect(error).not.toMatch(/hola/);
  });

  it("pasos 6 y 7: transcribir con el proveedor simulado y normalizar segmentos", async () => {
    // La entrega fallida dejó la sesión en `failed`: se reintenta desde el
    // principio, que es lo que la máquina permite.
    const reintento = await abrirCaptura(
      peticion({ meetingId: ids.meeting, source: "archivo", idempotencyKey: `reintento-${randomUUID()}` }),
    );
    sesionDeCaptura = (await reintento.json()).session.id;

    await grabacion(peticion({ action: "start" }), params({ id: sesionDeCaptura }));
    await grabacion(peticion({ action: "stop", duracionSegundos: 1500 }), params({ id: sesionDeCaptura }));
    const { path, token } = await (await pedirDestino(peticion(), params({ id: sesionDeCaptura }))).json();
    const bytes = audioFicticio();
    await admin.storage.from(BUCKET_AUDIO).uploadToSignedUrl(path, token, bytes, { contentType: "audio/wav" });
    await confirmarAudio(
      peticion({ bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") }),
      params({ id: sesionDeCaptura }),
    );

    const respuesta = await pedirTranscripcion(
      peticion({ proveedor: "simulado" }),
      params({ id: sesionDeCaptura }),
    );
    expect(respuesta.status).toBe(200);
    const cuerpo = await respuesta.json();
    expect(cuerpo.estado).toBe("completed");
    expect(cuerpo.simulado).toBe(true);
    expect(cuerpo.intervenciones).toBeGreaterThan(0);

    const guardados = await repo.listSegments(ids.meeting);
    expect(guardados).toHaveLength(cuerpo.intervenciones);
    expect(guardados.every((s) => s.is_final)).toBe(true);
  });

  it("una segunda solicitud de transcripción se rechaza: cada una se paga", async () => {
    const segunda = await pedirTranscripcion(
      peticion({ proveedor: "simulado" }),
      params({ id: sesionDeCaptura }),
    );
    expect(segunda.status).toBe(409);
    expect((await segunda.json()).error).toMatch(/ya tiene su transcripción|Ya se solicitó/);
  });

  it("una docente de otra institución no ve la sesión: 404, no 403", async () => {
    const propia = estado.session;
    estado.session = sesionAjena;
    try {
      const respuesta = await verCaptura(peticion(undefined, "GET"), params({ id: sesionDeCaptura }));
      // 404 y no 403 a propósito: un 403 confirmaría que esa sesión existe.
      expect(respuesta.status).toBe(404);
    } finally {
      estado.session = propia;
    }
  });

  it("paso 8: identificar hablantes", async () => {
    const segmentos = await repo.listSegments(ids.meeting);
    const etiquetas = [...new Set(segmentos.map((s) => s.speaker_label))];
    const participantes = await repo.listParticipants(ids.meeting);

    const mapa: Record<string, string | null> = {};
    etiquetas.forEach((etiqueta, indice) => {
      mapa[etiqueta] = participantes[indice]?.id ?? null;
    });
    const mapeados = await repo.setSpeakerMapping(ids.meeting, mapa);

    expect(mapeados.some((p) => p.speaker_label !== null)).toBe(true);
  });

  it("paso 9: el acta se genera por la cola y el manejador en segundo plano", async () => {
    // La reunión tiene que estar en `processing` para generar, que es donde la
    // deja detener la grabación. Se recorre el camino legítimo.
    await admin.from("meetings").update({ status: "recording" }).eq("id", ids.meeting);
    await admin.from("meetings").update({ status: "processing" }).eq("id", ids.meeting);

    const encolada = await generarActa(peticion({ meetingId: ids.meeting }));
    expect(encolada.status).toBe(202);
    const trabajo = await encolada.json();
    expect(trabajo.jobId).toBeTruthy();
    // El servidor dice por dónde despachar, en lugar de que el cliente adivine.
    expect(trabajo.dispatchPath).toBe("/api/dev/minutes-background");

    // El mismo manejador que despliega Netlify, con el mismo token.
    await manejadorDeFondo(
      new Request("http://local/fondo", {
        method: "POST",
        headers: { "X-Acta-Job": dispatchToken(trabajo.jobId) },
        body: trabajo.jobId,
      }),
    );

    const url = `http://local/estado?meetingId=${ids.meeting}&jobId=${trabajo.jobId}`;
    const consulta = await estadoDeGeneracion(new Request(url));
    expect(consulta.status).toBe(200);
    expect((await consulta.json()).state).toBe("completed");

    const acta = await repo.getLatestMinutes(ids.meeting);
    actaId = acta!.id;
    // Lo que importa de este paso: la fila dice que no lo escribió un modelo.
    expect(acta!.generator).toBe("demo");
    expect(acta!.model).toBe("simulado-v1");
    expect(acta!.content.review_warnings.join(" ")).toMatch(/SIMULADO/);
  });

  it("el trabajo sobrevive a que nadie lo esté mirando, y no se cobra dos veces", async () => {
    // Un segundo despacho del mismo trabajo ya completado no vuelve a generar.
    // Es la comprobación de que cerrar el navegador y volver no duplica el
    // gasto, porque el estado vive en la base y no en la pestaña.
    const antes = await repo.getLatestMinutes(ids.meeting);
    const trabajos = await admin
      .from("generation_jobs")
      .select("id,state")
      .eq("meeting_id", ids.meeting)
      .eq("state", "completed");
    expect(trabajos.data?.length).toBe(1);

    await manejadorDeFondo(
      new Request("http://local/fondo", {
        method: "POST",
        headers: { "X-Acta-Job": dispatchToken(trabajos.data![0].id as string) },
        body: trabajos.data![0].id as string,
      }),
    );

    const despues = await repo.getLatestMinutes(ids.meeting);
    expect(despues!.id).toBe(antes!.id);
    expect(despues!.version).toBe(antes!.version);
  });

  it("un despacho sin el token correcto no hace nada", async () => {
    const trabajos = await admin.from("generation_jobs").select("id").eq("meeting_id", ids.meeting);
    const antes = await repo.getLatestMinutes(ids.meeting);

    await manejadorDeFondo(
      new Request("http://local/fondo", {
        method: "POST",
        headers: { "X-Acta-Job": "0".repeat(64) },
        body: trabajos.data![0].id as string,
      }),
    );

    const despues = await repo.getLatestMinutes(ids.meeting);
    expect(despues!.id).toBe(antes!.id);
  });

  it("paso 10: revisar el acta", async () => {
    const acta = await repo.getMinutes(actaId);
    const editado = {
      ...acta!.content,
      summary: `${acta!.content.summary} Revisado durante la validación integral.`,
    };
    const guardada = await repo.updateMinutes(actaId, { edited_content: editado });

    expect(JSON.stringify(guardada)).toContain("validación integral");
  });

  it("paso 11: la vista previa del PDF, con su huella", async () => {
    const aprobada = await aprobarActa(peticion(undefined, "POST"), params({ id: actaId }));
    expect(aprobada.status).toBe(200);

    const pdf = await generarPdf(peticion(undefined, "POST"), params({ minutesId: actaId }));
    expect(pdf.status).toBe(200);
    const documento = await pdf.json();

    expect(documento.sha256).toMatch(/^[a-f0-9]{64}$/);

    const fila = await admin
      .from("documents")
      .select("id,sha256,storage_path")
      .eq("minutes_id", actaId)
      .single();
    expect(fila.error).toBeNull();
    rutaDelPdf = fila.data!.storage_path as string;

    // El archivo existe de verdad y su huella es la que se guardó: un PDF que
    // no se puede volver a comprobar no sirve como evidencia.
    const descargado = await admin.storage.from("acta-documents").download(rutaDelPdf);
    expect(descargado.error).toBeNull();
    const bytes = new Uint8Array(await descargado.data!.arrayBuffer());
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(fila.data!.sha256);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("paso 12: la auditoría cuenta el recorrido y dice que fue simulado", async () => {
    const auditoria = await repo.listAudit(ids.meeting);
    const acciones = auditoria.map((a) => a.action);

    for (const esperada of ["capture.opened", "capture.transcribed", "minutes.generated", "minutes.approved", "document.generated"]) {
      expect(acciones, `falta ${esperada} en la auditoría`).toContain(esperada);
    }

    const transcrita = auditoria.find((a) => a.action === "capture.transcribed");
    expect(transcrita!.metadata_json.simulado).toBe(true);
    expect(transcrita!.metadata_json.proveedor).toBe("simulado");

    // Y nada del contenido de la reunión acabó en los metadatos de auditoría.
    expect(JSON.stringify(auditoria)).not.toMatch(/Cita literal/);
  });
});
