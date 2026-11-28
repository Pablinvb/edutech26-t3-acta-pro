import { createHash, randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  adminClient,
  cleanupFixture,
  createApprovedMeeting,
  fixtureIds,
  localStack,
  signedInClient,
  sqlScalar,
} from "./local-stack";
import { SupabaseRepository } from "@/lib/data/supabase-repository";
import { confirmarTransferencia, prepararDestino, rutaDelAudio } from "@/lib/capture/audio";
import { completarCaptura } from "@/lib/capture/complete";
import { transcribirAhora } from "@/lib/capture/flow";
import {
  abrirSesion,
  avanzar,
  BUCKET_AUDIO,
  cambiarSinEvento,
  cancelarSesion,
  listarEventos,
  obtenerSesion,
  cerrarSinEvento,
  confirmarProveedor,
  MINUTOS_GRABANDO,
  MINUTOS_SIN_LATIDO,
  recuperarInterrumpidas,
  registrarLatido,
  reservarProveedor,
  sesionActiva,
  type CaptureSession,
} from "@/lib/capture/repository";
import { POST as enviarLatido } from "@/app/api/capture/sessions/[id]/heartbeat/route";
import { resetEnvCache } from "@/lib/env";
import type { Session } from "@/lib/session";

/**
 * El recorrido completo de una captura, contra la base y el almacenamiento
 * **locales**.
 *
 * ## Qué es real aquí y qué no
 *
 * | Pieza | Real en esta prueba |
 * | --- | --- |
 * | Postgres, sus disparadores y sus índices | **Sí** |
 * | Almacenamiento privado y la subida del audio | **Sí** |
 * | Aislamiento institucional | **Sí** |
 * | El audio | No: unos bytes inventados |
 * | El proveedor de transcripción | No: el simulado, rotulado como tal |
 * | El dispositivo PLAUD | No existe. No se simula ninguno |
 *
 * El audio ficticio y el proveedor simulado son la única forma de recorrer el
 * flujo hoy, y por eso la columna `provider` admite el valor `simulado`: una
 * fila que no dijera de dónde salió su transcripción se leería, meses después,
 * como si hubiera salido de una reunión.
 *
 * **Nada de esto demuestra que un PLAUD funcione.** Demuestra que la mitad que
 * vive en ACTA PRO hace lo que dice, que es lo único comprobable sin el aparato.
 */

/** Unos bytes cualesquiera con cabecera de WAV, para que el bucket los admita. */
function audioFicticio(): Uint8Array {
  const bytes = new Uint8Array(2048);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  bytes.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"
  for (let i = 44; i < bytes.length; i += 1) bytes[i] = i % 251;
  return bytes;
}

describe("captura con dispositivo externo contra la pila local", () => {
  const ids = fixtureIds();
  const otros = fixtureIds();
  let actor: string;
  let otroActor: string;
  let tokenTitular: string;
  let tokenAjeno: string;
  let repo: SupabaseRepository;
  let sesionDocente: Session;

  beforeAll(async () => {
    const stack = localStack();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", stack.apiUrl);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", stack.serviceKey);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", stack.anonKey);
    vi.stubEnv("DEMO_MODE", "true");
    resetEnvCache();

    const auth = await signedInClient(ids.email);
    actor = auth.userId;
    tokenTitular = (await auth.client.auth.getSession()).data.session!.access_token;
    const admin = adminClient();
    repo = new SupabaseRepository(auth.client, admin);
    await createApprovedMeeting(admin, ids, actor);

    // Una segunda institución, para comprobar el aislamiento de verdad y no
    // dando por bueno que las políticas están bien escritas.
    const otroAuth = await signedInClient(otros.email);
    otroActor = otroAuth.userId;
    tokenAjeno = (await otroAuth.client.auth.getSession()).data.session!.access_token;
    await createApprovedMeeting(admin, otros, otroActor);

    const profile = await repo.getProfile(actor);
    const institution = await repo.getInstitution(ids.institution);
    sesionDocente = {
      profile: profile!,
      institution: institution!,
      mode: "supabase",
      repository: repo,
    };
  });

  /**
   * Cada prueba deja su reunion libre para la siguiente.
   *
   * No es cortesia: el indice de captura activa solo admite una sesion sin
   * terminar por reunion, asi que una prueba que deja la suya abierta hace
   * fallar a la de despues por un motivo que no tiene nada que ver con lo que
   * esa otra queria comprobar. Se escribe con el rol de servicio porque es
   * limpieza del montaje, no una operacion de la aplicacion.
   */
  afterEach(async () => {
    for (const reunion of [ids.meeting, otros.meeting]) {
      await adminClient()
        .from("capture_sessions")
        .update({ state: "failed", failure_reason: "Limpieza de la prueba." })
        .eq("meeting_id", reunion)
        .not("state", "in", "(completed,failed)");
    }
  });

  afterAll(() => {
    cleanupFixture(ids);
    cleanupFixture(otros);
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  /**
   * Envejece una sesion para que el barrido la considere abandonada.
   *
   * Hay que desactivar el disparador para conseguirlo, y el motivo es
   * interesante: `protect_capture_state` escribe `NEW.updated_at = now()` en
   * **todo** UPDATE, de modo que la antiguedad de una sesion no se puede
   * falsificar desde la aplicacion ni con el rol de servicio. Eso es
   * exactamente lo que se quiere en produccion -nadie puede hacer pasar por
   * vieja una captura viva para que el barrido la cierre- y es justo lo que
   * obliga a esta maniobra aqui.
   *
   * Es montaje de la prueba, no una operacion de la aplicacion, igual que la
   * limpieza de firmas finalizadas en `cleanupFixture`.
   */
  function envejecer(sessionId: string, horas: number) {
    sqlScalar(
      "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_state_trigger; " +
        `UPDATE public.capture_sessions SET updated_at = now() - interval '${horas} hours' WHERE id = '${sessionId}'; ` +
        "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_state_trigger; " +
        "SELECT 1",
    );
  }

  /** Igual que `envejecer`, pero sobre la marca del latido. */
  function envejecerLatido(sessionId: string, minutos: number) {
    sqlScalar(
      "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_state_trigger; " +
        `UPDATE public.capture_sessions SET last_seen_at = now() - interval '${minutos} minutes' WHERE id = '${sessionId}'; ` +
        "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_state_trigger; " +
        "SELECT 1",
    );
  }

  /** Y sobre la fecha de creación, para comprobar el tope duro. */
  function envejecerCreacion(sessionId: string, horas: number) {
    sqlScalar(
      "ALTER TABLE public.capture_sessions DISABLE TRIGGER protect_capture_state_trigger; " +
        `UPDATE public.capture_sessions SET created_at = now() - interval '${horas} hours' WHERE id = '${sessionId}'; ` +
        "ALTER TABLE public.capture_sessions ENABLE TRIGGER protect_capture_state_trigger; " +
        "SELECT 1",
    );
  }

  /** Lleva una sesión recién abierta hasta el punto de poder transferir audio. */
  async function hastaTransferir(sesion: CaptureSession): Promise<CaptureSession> {
    const conectando = await cambiarSinEvento(sesion, "connecting");
    const conectada = await cambiarSinEvento(conectando, "connected");
    const grabando = await avanzar(conectada, "recording.started");
    return avanzar(grabando, "recording.stopped", { duracion_segundos: 95 });
  }

  it("recorre captura, audio, transcripción simulada y segmentos guardados", async () => {
    const { sesion, creada } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "plaud",
      idempotencyKey: `recorrido-${randomUUID()}`,
    });
    expect(creada).toBe(true);
    expect(sesion.state).toBe("disconnected");

    const detenida = await hastaTransferir(sesion);
    expect(detenida.state).toBe("transferring");

    // Destino privado y subida, como la haría la aplicación nativa.
    const destino = await prepararDestino(detenida);
    expect(destino.bucket).toBe(BUCKET_AUDIO);
    expect(destino.path).toBe(rutaDelAudio(detenida));

    const bytes = audioFicticio();
    const subida = await adminClient()
      .storage.from(BUCKET_AUDIO)
      .uploadToSignedUrl(destino.path, destino.token, bytes, { contentType: "audio/wav" });
    expect(subida.error).toBeNull();

    const huella = createHash("sha256").update(bytes).digest("hex");
    const transferida = await confirmarTransferencia(detenida, bytes.byteLength, huella);
    expect(transferida.state).toBe("transcribing");
    expect(transferida.audio_sha256).toBe(huella);

    // Proveedor simulado: no transcribe nada y lo dice.
    const pedida = await avanzar(
      transferida,
      "transcription.requested",
      { proveedor: "simulado" },
      { provider: "simulado" },
    );
    const resultado = await transcribirAhora(pedida, "simulado");
    expect(resultado.simulado).toBe(true);
    expect(resultado.segments.length).toBeGreaterThan(0);

    const cerrada = await completarCaptura(sesionDocente, pedida, "simulado", resultado);
    expect(cerrada.estado).toBe("completed");
    expect(cerrada.simulado).toBe(true);
    expect(cerrada.intervenciones).toBe(resultado.segments.length);

    // Los segmentos acabaron donde acaban los de Deepgram, que es lo que hace
    // que el resto del flujo no tenga que saber de dónde vinieron.
    const guardados = await repo.listSegments(ids.meeting);
    expect(guardados).toHaveLength(resultado.segments.length);
    expect(guardados[0].is_final).toBe(true);

    // Identificación de hablantes: el paso siguiente del flujo existente.
    const participantes = await repo.listParticipants(ids.meeting);
    const etiqueta = guardados[0].speaker_label;
    if (participantes.length > 0) {
      const mapeados = await repo.setSpeakerMapping(ids.meeting, {
        [etiqueta]: participantes[0].id,
      });
      expect(mapeados.some((p) => p.speaker_label === etiqueta)).toBe(true);
    }

    // El historial cuenta la secuencia completa, en orden y sin huecos.
    const eventos = await listarEventos(sesion.id);
    expect(eventos.map((e) => e.event)).toEqual([
      "recording.started",
      "recording.stopped",
      "audio.transferred",
      "transcription.requested",
      "transcription.completed",
    ]);

    // Y ninguno lleva contenido de la reunión.
    for (const evento of eventos) {
      expect(JSON.stringify(evento.payload)).not.toMatch(/acuerdo|reunión|alumna/i);
    }

    // Y la auditoría dice que fue simulado, no solo la respuesta HTTP.
    const auditoria = await repo.listAudit(ids.meeting);
    const transcrita = auditoria.find((a) => a.action === "capture.transcribed");
    expect(transcrita?.metadata_json.simulado).toBe(true);
    expect(transcrita?.metadata_json.proveedor).toBe("simulado");
  });

  it("un reintento con la misma clave devuelve la misma sesión, no una nueva", async () => {
    const clave = `reintento-${randomUUID()}`;
    const entrada = {
      meetingId: otros.meeting,
      institutionId: otros.institution,
      source: "plaud" as const,
      idempotencyKey: clave,
    };

    // El actor de la otra institución no importa para esta comprobación: lo que
    // se mide es la idempotencia, y el aislamiento tiene su propia prueba.
    const primera = await abrirSesion({ ...entrada, actorId: otroActor });
    expect(primera.creada).toBe(true);

    const segunda = await abrirSesion({ ...entrada, actorId: otroActor });
    expect(segunda.creada).toBe(false);
    expect(segunda.sesion.id).toBe(primera.sesion.id);

    await cancelarSesion(segunda.sesion);
  });

  it("no deja abrir una segunda captura mientras la primera no termina", async () => {
    const abierta = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "microfono",
      idempotencyKey: `activa-${randomUUID()}`,
    });

    await expect(
      abrirSesion({
        meetingId: ids.meeting,
        institutionId: ids.institution,
        actorId: actor,
        source: "microfono",
        // Clave distinta: no es un reintento, es una segunda captura.
        idempotencyKey: `otra-${randomUUID()}`,
      }),
    ).rejects.toThrow(/captura sin terminar/);

    // Y al cancelar la primera, la reunión vuelve a admitir capturas: si
    // `disconnected` contara como terminada, esta comprobación pasaría sin que
    // el índice sirviera de nada.
    await cancelarSesion(abierta.sesion);
    const tras = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "microfono",
      idempotencyKey: `tercera-${randomUUID()}`,
    });
    expect(tras.creada).toBe(true);
    await cancelarSesion(tras.sesion);
  });

  it("la base rechaza una transición imposible aunque la aplicación la pidiera", async () => {
    const { sesion } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "microfono",
      idempotencyKey: `imposible-${randomUUID()}`,
    });

    // Se salta la comprobación de la aplicación a propósito, escribiendo
    // directamente con el rol de servicio: lo que se mide es el disparador de
    // Postgres, que es la autoridad. Si solo lo impidiera la aplicación, un
    // cliente que llamara a la API por su cuenta lo conseguiría.
    const salto = await adminClient()
      .from("capture_sessions")
      .update({ state: "transcribing" })
      .eq("id", sesion.id);

    expect(salto.error).not.toBeNull();
    expect(salto.error?.message).toMatch(/Transición de captura inválida/);

    const intacta = await obtenerSesion(sesion.id);
    expect(intacta?.state).toBe("disconnected");
    await cancelarSesion(intacta!);
  });

  it("no se puede declarar una transferencia sin audio subido", async () => {
    const { sesion } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "plaud",
      idempotencyKey: `sin-audio-${randomUUID()}`,
    });
    const detenida = await hastaTransferir(sesion);

    // Sin esta comprobación, la sesión avanzaría a `transcribing` y se pediría
    // -y se pagaría- la transcripción de un archivo que no existe.
    await expect(
      confirmarTransferencia(detenida, 1024, "a".repeat(64)),
    ).rejects.toThrow(/No hay audio/);

    const intacta = await obtenerSesion(sesion.id);
    expect(intacta?.state).toBe("transferring");
  });

  it("detecta una transferencia incompleta cotejando los bytes", async () => {
    const { sesion } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "plaud",
      idempotencyKey: `incompleta-${randomUUID()}`,
    });
    const detenida = await hastaTransferir(sesion);
    const destino = await prepararDestino(detenida);
    const bytes = audioFicticio();
    await adminClient()
      .storage.from(BUCKET_AUDIO)
      .uploadToSignedUrl(destino.path, destino.token, bytes, { contentType: "audio/wav" });

    await expect(
      confirmarTransferencia(detenida, bytes.byteLength + 500, createHash("sha256").digest("hex")),
    ).rejects.toThrow(/quedó incompleta/);
    await expect(confirmarTransferencia(detenida, bytes.byteLength, "0".repeat(64))).rejects.toThrow(/no coincide/);
    expect((await obtenerSesion(detenida.id))?.state).toBe("transferring");
  });

  it("el barrido de interrumpidas no alcanza a otra institución", async () => {
    const ajena = await abrirSesion({
      meetingId: otros.meeting,
      institutionId: otros.institution,
      actorId: otroActor,
      source: "plaud",
      idempotencyKey: `ajena-${randomUUID()}`,
    });

    envejecer(ajena.sesion.id, 5);

    // Barrido pedido por la primera institución: no debe tocarla.
    const propio = await recuperarInterrumpidas(ids.institution, 15);
    expect(propio.cerradas).not.toContain(ajena.sesion.id);
    expect((await obtenerSesion(ajena.sesion.id))?.state).toBe("disconnected");

    // Y el de su propia institución sí la cierra, de modo que la comprobación
    // anterior no pasa por no haber nada que cerrar.
    const ajeno = await recuperarInterrumpidas(otros.institution, 15);
    expect(ajeno.cerradas).toContain(ajena.sesion.id);

    const cerrada = await obtenerSesion(ajena.sesion.id);
    expect(cerrada?.state).toBe("failed");
    expect(cerrada?.failure_reason).toMatch(/interrumpida/);
    expect(await sesionActiva(otros.meeting)).toBeNull();
  });

  it("el barrido no cierra una captura que ya pidió transcripción", async () => {
    const { sesion } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "plaud",
      idempotencyKey: `con-coste-${randomUUID()}`,
    });
    const detenida = await hastaTransferir(sesion);
    const destino = await prepararDestino(detenida);
    const bytes = audioFicticio();
    await adminClient()
      .storage.from(BUCKET_AUDIO)
      .uploadToSignedUrl(destino.path, destino.token, bytes, { contentType: "audio/wav" });
    const transferida = await confirmarTransferencia(
      detenida,
      bytes.byteLength,
      createHash("sha256").update(bytes).digest("hex"),
    );
    const pedida = await avanzar(
      transferida,
      "transcription.requested",
      { proveedor: "simulado" },
      { provider: "simulado" },
    );

    envejecer(pedida.id, 5);

    // `transcribing` significa dinero gastado y un resultado que puede estar en
    // camino. Cerrarla lo perdería, así que se enumera para que alguien la mire.
    const barrido = await recuperarInterrumpidas(ids.institution, 15);
    expect(barrido.conCoste).toContain(pedida.id);
    expect(barrido.cerradas).not.toContain(pedida.id);
    expect((await obtenerSesion(pedida.id))?.state).toBe("transcribing");

    // Y cancelarla a mano tampoco se permite, por lo mismo.
    await expect(cancelarSesion(pedida)).rejects.toThrow(/no se puede cancelar/);
  });

  it("el barrido no cierra una grabación larga que sigue en curso", async () => {
    const { sesion } = await abrirSesion({
      meetingId: ids.meeting,
      institutionId: ids.institution,
      actorId: actor,
      source: "plaud",
      idempotencyKey: `larga-${randomUUID()}`,
    });
    const conectando = await cambiarSinEvento(sesion, "connecting");
    const conectada = await cambiarSinEvento(conectando, "connected");
    const grabando = await avanzar(conectada, "recording.started");
    expect(grabando.state).toBe("recording");

    // Esta es la prueba del fallo que tenía el barrido. Durante una grabación
    // **no hay ningun UPDATE**, de modo que `updated_at` se queda clavado en el
    // instante en que empezó. Con un umbral único de noventa minutos, una
    // grabación de tres horas -que PLAUD admite, su máximo documentado son
    // cinco- se habría cerrado como abandonada con la reunión en marcha.
    envejecer(grabando.id, 3);

    const barrido = await recuperarInterrumpidas(ids.institution, 15);
    expect(barrido.cerradas).not.toContain(grabando.id);
    expect((await obtenerSesion(grabando.id))?.state).toBe("recording");

    envejecer(grabando.id, MINUTOS_GRABANDO / 60 + 1);
    const segundo = await recuperarInterrumpidas(ids.institution, 15);
    expect(segundo.grabacionesPorRevisar).toContain(grabando.id);
    expect((await obtenerSesion(grabando.id))?.state).toBe("recording");
  });

  describe("distinguir una captura viva de una abandonada", () => {
    /** Lleva una sesión hasta `recording` y devuelve la fila. */
    async function grabando(clave: string) {
      const { sesion } = await abrirSesion({
        meetingId: ids.meeting,
        institutionId: ids.institution,
        actorId: actor,
        source: "plaud",
        idempotencyKey: clave,
      });
      const conectando = await cambiarSinEvento(sesion, "connecting");
      const conectada = await cambiarSinEvento(conectando, "connected");
      return avanzar(conectada, "recording.started");
    }

    it("autentica el Bearer nativo y rechaza al docente de otra institución", async () => {
      const sesion = await grabando(`nativa-${randomUUID()}`);
      const enviar = (token: string) => enviarLatido(new Request("http://localhost", {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      }), { params: Promise.resolve({ id: sesion.id }) });
      expect((await enviar("invalido")).status).toBe(401);
      expect((await enviar(tokenAjeno)).status).toBe(404);
      expect((await obtenerSesion(sesion.id))?.last_seen_at).toBeNull();
      expect((await enviar(tokenTitular)).status).toBe(200);
      expect((await obtenerSesion(sesion.id))?.last_seen_at).not.toBeNull();
    });

    it("el latido no cambia el estado, solo dice que sigue viva", async () => {
      const sesion = await grabando(`latido-${randomUUID()}`);
      expect(sesion.last_seen_at).toBeNull();

      const latida = await registrarLatido(sesion);

      // Si un latido pudiera mover la sesión, dejaría de ser una señal y
      // pasaría a ser otra forma de escribir: el barrido volvería a no poder
      // distinguir una captura viva de una abandonada.
      expect(latida.state).toBe("recording");
      expect(latida.last_seen_at).not.toBeNull();
    });

    it("una desconexión de veinte minutos permite retomar la grabación", async () => {
      const sesion = await grabando(`detectada-${randomUUID()}`);
      const latida = await registrarLatido(sesion);

      // Tres horas de grabación con latido reciente: sigue viva.
      envejecer(latida.id, 3);
      await registrarLatido((await obtenerSesion(latida.id))!);
      expect((await recuperarInterrumpidas(ids.institution)).cerradas).not.toContain(latida.id);

      envejecerLatido(latida.id, MINUTOS_SIN_LATIDO + 5);
      const barrido = await recuperarInterrumpidas(ids.institution);
      expect(barrido.cerradas).not.toContain(latida.id);
      expect((await registrarLatido(latida)).state).toBe("recording");
    });

    it("una captura antigua con actividad reciente sigue abierta", async () => {
      const sesion = await grabando(`tope-${randomUUID()}`);
      const latida = await registrarLatido(sesion);

      envejecerCreacion(latida.id, 11);
      expect((await recuperarInterrumpidas(ids.institution)).cerradas).not.toContain(latida.id);
    });

    it("el barrido pierde la carrera si la captura volvió a latir", async () => {
      const antigua = await grabando(`carrera-${randomUUID()}`);
      await registrarLatido(antigua);
      await expect(cerrarSinEvento(antigua, "Sin actividad")).rejects.toThrow();
    });

    it("un latido sobre una captura terminada no la reabre", async () => {
      const sesion = await grabando(`terminada-${randomUUID()}`);
      const cerrada = await cerrarSinEvento(sesion, "Prueba del latido.");

      await expect(registrarLatido(cerrada)).rejects.toThrow(/ya terminó/);
    });
  });

  describe("un cargo no se duplica si se pierde la respuesta", () => {
    /** Deja una sesión lista para pedir transcripción. */
    async function listaParaTranscribir(clave: string) {
      const { sesion } = await abrirSesion({
        meetingId: ids.meeting,
        institutionId: ids.institution,
        actorId: actor,
        source: "archivo",
        idempotencyKey: clave,
      });
      const detenida = await hastaTransferir(sesion);
      const destino = await prepararDestino(detenida);
      const bytes = audioFicticio();
      await adminClient()
        .storage.from(BUCKET_AUDIO)
        .uploadToSignedUrl(destino.path, destino.token, bytes, { contentType: "audio/wav" });
      return confirmarTransferencia(
        detenida,
        bytes.byteLength,
        createHash("sha256").update(bytes).digest("hex"),
      );
    }

    it("la reserva deja la sesión como «pedida sin confirmar»", async () => {
      const sesion = await listaParaTranscribir(`reserva-${randomUUID()}`);
      const reservada = await reservarProveedor(sesion, "simulado");

      // Este estado significa «puede haber un cargo y no lo sabemos». Antes no
      // existía: si la respuesta del proveedor se perdía, la sesión quedaba sin
      // proveedor y un reintento volvía a pedir, con dos trabajos y dos cargos
      // por el mismo audio.
      expect(reservada.provider).toBe("simulado");
      expect(reservada.provider_confirmed).toBe(false);

      const confirmada = await confirmarProveedor(reservada, "ref-123");
      expect(confirmada.provider_confirmed).toBe(true);
      expect(confirmada.provider_transcription_id).toBe("ref-123");
      const auditoria = await adminClient().from("audit_logs").select("action")
        .contains("metadata_json", { session_id: sesion.id }).order("created_at");
      expect(auditoria.error).toBeNull();
      expect(auditoria.data?.map(fila => fila.action)).toEqual(
        expect.arrayContaining(["capture.provider_reserved", "capture.provider_confirmed"]),
      );
    });

    it("dos reservas simultáneas: solo una pasa", async () => {
      const sesion = await listaParaTranscribir(`concurrente-${randomUUID()}`);

      const resultados = await Promise.allSettled([
        reservarProveedor(sesion, "simulado"),
        reservarProveedor(sesion, "simulado"),
      ]);

      // Es el caso del doble clic, y lo resuelve la base con un UPDATE
      // condicional, no la aplicación comprobando antes: entre comprobar y
      // escribir cabe la otra petición.
      expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(resultados.filter((r) => r.status === "rejected")).toHaveLength(1);
    });

    it("la base impide cambiar el proveedor de una captura ya reservada", async () => {
      const sesion = await listaParaTranscribir(`cambiar-${randomUUID()}`);
      await reservarProveedor(sesion, "simulado");

      // Se intenta con el rol de servicio, saltándose la aplicación: lo que se
      // mide es el disparador. Cambiar el proveedor a mitad sería pedir a uno y
      // cobrar a otro, y es la forma de pagar dos veces esquivando la reserva.
      const cambio = await adminClient()
        .from("capture_sessions")
        .update({ provider: "deepgram" })
        .eq("id", sesion.id);

      expect(cambio.error).not.toBeNull();
      expect(cambio.error?.message).toMatch(/no se puede cambiar/);
    });

    it("la base impide desconfirmar una solicitud confirmada", async () => {
      const sesion = await listaParaTranscribir(`desconfirmar-${randomUUID()}`);
      const reservada = await reservarProveedor(sesion, "simulado");
      await confirmarProveedor(reservada, null);

      // Si se pudiera desconfirmar, un cliente volvería a pedir -y a pagar- una
      // transcripción ya solicitada.
      const vuelta = await adminClient()
        .from("capture_sessions")
        .update({ provider_confirmed: false })
        .eq("id", sesion.id);

      expect(vuelta.error).not.toBeNull();
      expect(vuelta.error?.message).toMatch(/desconfirmar/);
    });
  });
});
