"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatClock } from "@/lib/utils";

interface Grabacion {
  id: string;
  file_id: string;
  title: string;
  recorded_at: string | null;
  seconds: number | null;
  requested_meeting_id: string | null;
  requested_at: string | null;
  capture_session_id: string | null;
  imported_at: string | null;
  failure_reason: string | null;
  synced_at: string;
}

/** La orden que el docente ejecuta en su equipo para que el agente trabaje. */
const ORDEN_AGENTE = "node scripts/plaud-produccion.mjs --importar";

/** Cada cuánto se vuelve a preguntar mientras algo está en marcha. */
const REFRESCO_MS = 15_000;

/**
 * A partir de cuándo una petición sin audio deja de ser «recién pedida».
 *
 * No es un capricho: la diferencia entre «el agente está en ello» y «el agente
 * no se está ejecutando» es lo único que el docente necesita saber para actuar,
 * y antes la pantalla decía lo mismo en los dos casos.
 */
const MINUTOS_PARA_SOSPECHAR = 10;

type Situacion =
  | "sin_importar"
  | "esperando"
  | "estancada"
  | "otra_reunion"
  | "importada"
  | "transcrita"
  | "fallida";

function situacionDe(g: Grabacion, meetingId: string): Situacion {
  if (g.capture_session_id) return "importada";
  if (g.failure_reason) return "fallida";
  if (!g.requested_meeting_id) return "sin_importar";
  if (g.requested_meeting_id !== meetingId) return "otra_reunion";
  const pedidaHace = g.requested_at ? (Date.now() - Date.parse(g.requested_at)) / 60000 : 0;
  return pedidaHace > MINUTOS_PARA_SOSPECHAR ? "estancada" : "esperando";
}

const ETIQUETA: Record<Situacion, { texto: string; tono: BadgeTone }> = {
  sin_importar: { texto: "Sin importar", tono: "neutral" },
  esperando: { texto: "Transfiriendo", tono: "info" },
  estancada: { texto: "Esperando al agente", tono: "review" },
  otra_reunion: { texto: "Pedida en otra reunión", tono: "review" },
  importada: { texto: "Importada", tono: "verified" },
  transcrita: { texto: "Transcrita", tono: "verified" },
  fallida: { texto: "Falló", tono: "danger" },
};

/**
 * «Mis grabaciones de PLAUD».
 *
 * ## De dónde sale esta lista, y por qué importa saberlo
 *
 * **No sale de PLAUD en este momento.** Sale del catálogo que el agente local
 * publicó en ACTA PRO la última vez que se ejecutó, y la pantalla dice cuándo
 * fue. La razón es que PLAUD no ofrece ninguna vía oficial para que un servidor
 * remoto lea una cuenta personal: lo único que puede hablar con la cuenta es su
 * CLI, autenticado en el equipo de la persona.
 *
 * La ventaja de hacerlo así es la que se buscaba: esta lista se ve **desde
 * cualquier equipo**, con el agente encendido o no.
 *
 * El límite, dicho sin disimulo en la propia pantalla: si una grabación es más
 * nueva que la última sincronización, aquí no está todavía.
 *
 * ## Qué cambió, y por qué hacía falta
 *
 * La versión anterior dejaba al docente mirando «Esperando al agente» sin decir
 * qué hacer, y cuando la importación terminaba tampoco ofrecía cómo seguir. Las
 * dos cosas son el mismo error: la pantalla contaba un estado en lugar de
 * ofrecer la acción siguiente. Ahora:
 *
 * - Distingue **transfiriendo** de **esperando al agente**, que no es lo mismo:
 *   lo segundo significa que hace falta ejecutar algo en el equipo, y lo dice.
 * - Se actualiza sola mientras algo está en marcha, y deja de hacerlo cuando no.
 * - Un fallo se puede **volver a pedir** sin repetir nada a mano.
 * - Una grabación importada ofrece **pedir la transcripción**, que es el paso
 *   que faltaba, con la advertencia de coste antes de gastar un céntimo.
 *
 * ## Qué no hace
 *
 * **No inventa grabaciones.** Si el catálogo está vacío, lo dice y explica qué
 * hacer. Y no transcribe por su cuenta: la transcripción se pide, se confirma y
 * se cobra una sola vez.
 *
 * Esto es el catálogo de PLAUD Cloud. **No tiene nada que ver con la conexión
 * Bluetooth del dispositivo**, que es otra fuente y vive en el selector de
 * abajo.
 */
export function PlaudRecordingsPanel({
  meetingId,
  transcripcionHecha = false,
}: {
  meetingId: string;
  /**
   * Si esta reunión ya tiene su transcripción guardada.
   *
   * Lo calcula el servidor a partir del estado de la reunión. El catálogo no
   * lo sabe —solo conoce la importación— y sin este dato la pantalla ofrecía
   * «Pedir la transcripción» sobre algo ya transcrito, que es afirmar una cosa
   * falsa y además invita a un clic que el servidor rechazaría.
   */
  transcripcionHecha?: boolean;
}) {
  const router = useRouter();
  const [grabaciones, setGrabaciones] = useState<Grabacion[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  // Para no pisar un aviso recién mostrado con el refresco automático.
  const montado = useRef(true);

  const consultar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const respuesta = await fetch("/api/plaud/catalogue", { cache: "no-store" });
      if (!respuesta.ok) {
        const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
        throw new Error(cuerpo.error ?? "No se pudo consultar el catálogo.");
      }
      const datos = (await respuesta.json()) as { recordings: Grabacion[] };
      if (!montado.current) return;
      setError(null);
      setGrabaciones(datos.recordings);
    } catch (fallo) {
      if (!montado.current) return;
      // En un refresco automático no se borra la lista que ya se veía: un
      // parpadeo de red no debe vaciar la pantalla.
      if (!silencioso) setGrabaciones(null);
      setError(fallo instanceof Error ? fallo.message : "No se pudo consultar el catálogo.");
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    montado.current = true;
    const inicial = window.setTimeout(() => { void consultar(); }, 0);
    return () => {
      montado.current = false;
      window.clearTimeout(inicial);
    };
  }, [consultar]);

  const situaciones = useMemo(
    () => (grabaciones ?? []).map((g) => situacionDe(g, meetingId)),
    [grabaciones, meetingId],
  );

  // **El refresco se detiene cuando no hay nada que esperar.** Sondear una
  // pantalla quieta gasta batería y peticiones sin informar de nada.
  const hayMovimiento = situaciones.some((s) => s === "esperando" || s === "estancada" || s === "otra_reunion");

  useEffect(() => {
    if (!hayMovimiento) return;
    const temporizador = window.setInterval(() => { void consultar(true); }, REFRESCO_MS);
    return () => window.clearInterval(temporizador);
  }, [hayMovimiento, consultar]);

  async function pedirImportacion(fileId: string) {
    setOcupado(fileId);
    setError(null);
    setAviso(null);
    try {
      const respuesta = await fetch("/api/plaud/catalogue", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fileId, meetingId }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo pedir la importación.");
      setAviso(
        "Importación solicitada. Ejecute el agente en el equipo donde está su sesión de PLAUD; " +
          "esta lista se actualizará sola en cuanto el audio llegue.",
      );
      await consultar(true);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo pedir la importación.");
    } finally {
      setOcupado(null);
    }
  }

  async function pedirTranscripcion(g: Grabacion) {
    if (!g.capture_session_id) return;
    const minutos = g.seconds ? Math.round(g.seconds / 60) : null;
    // La confirmación dice **qué** se va a transcribir y que cuesta. Un aviso
    // genérico no permite decidir.
    const confirmado = window.confirm(
      `Se pedirá la transcripción de «${g.title}»` +
        (minutos ? ` (${minutos} minutos de audio)` : "") +
        ".\n\nEsto consume crédito del proveedor y se cobra una sola vez por grabación. ¿Continuar?",
    );
    if (!confirmado) return;

    setOcupado(g.file_id);
    setError(null);
    setAviso(null);
    try {
      const respuesta = await fetch(`/api/capture/sessions/${g.capture_session_id}/transcription`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proveedor: "deepgram" }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo pedir la transcripción.");
      setAviso("Transcripción solicitada. Al terminar podrá continuar con la asignación de hablantes.");
      await consultar(true);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo pedir la transcripción.");
    } finally {
      setOcupado(null);
    }
  }

  const ultimaSincronizacion = grabaciones?.reduce<string | null>(
    (reciente, g) => (!reciente || g.synced_at > reciente ? g.synced_at : reciente),
    null,
  );
  const esperando = situaciones.filter((s) => s === "esperando" || s === "estancada").length;

  return (
    <Card>
      <CardHeader>
        <span className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Mis grabaciones de PLAUD</CardTitle>
          <Button variant="secondary" size="sm" onClick={() => void consultar()} disabled={cargando}>
            {cargando ? "Actualizando…" : "Actualizar la lista"}
          </Button>
        </span>
        <CardDescription>
          Grabaciones sincronizadas desde su cuenta de PLAUD, de la más reciente a la más antigua.
          {ultimaSincronizacion ? (
            <> Última sincronización: {new Date(ultimaSincronizacion).toLocaleString("es-EC")}.</>
          ) : null}
          {hayMovimiento ? <> Esta lista se actualiza sola cada 15 segundos mientras haya algo en marcha.</> : null}
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-4">
        <Alert tone="info" title="Esta lista la publica el agente de su equipo">
          <p>
            PLAUD no permite que un servidor consulte una cuenta personal, así que lo que ve aquí es
            lo que el agente local sincronizó. <strong>No es audio Bluetooth en vivo</strong> ni tiene
            relación con el selector de dispositivo de más abajo. Una grabación más nueva que la
            última sincronización todavía no aparecerá.
          </p>
        </Alert>

        {error ? (
          <Alert tone="danger" title="No se pudo completar la operación">
            {error}
          </Alert>
        ) : null}
        {aviso ? <Alert tone="verified" title="Solicitado">{aviso}</Alert> : null}

        {esperando > 0 ? (
          <Alert tone="review" title={`${esperando} importación(es) esperan al agente`}>
            <p>
              ACTA PRO ya anotó la solicitud. El audio solo lo puede traer el agente, que se ejecuta
              en el equipo donde está iniciada su sesión del CLI de PLAUD. Ejecútelo allí:
            </p>
            <code className="mt-2 block rounded bg-white/60 px-2 py-1 font-mono text-xs">{ORDEN_AGENTE}</code>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={() => {
                void navigator.clipboard?.writeText(ORDEN_AGENTE).then(
                  () => {
                    setCopiado(true);
                    window.setTimeout(() => setCopiado(false), 2500);
                  },
                  () => undefined,
                );
              }}
            >
              {copiado ? "Copiada" : "Copiar la orden"}
            </Button>
          </Alert>
        ) : null}

        {cargando && grabaciones === null ? <p className="text-sm text-ink-muted">Consultando…</p> : null}

        {grabaciones !== null && grabaciones.length === 0 ? (
          <Alert tone="review" title="Todavía no hay grabaciones sincronizadas">
            <p>
              No se inventa ninguna lista: su catálogo está vacío. Ejecute el agente en el equipo
              donde tiene iniciada la sesión del CLI de PLAUD:
            </p>
            <code className="mt-2 block rounded bg-white/60 px-2 py-1 font-mono text-xs">
              node scripts/plaud-produccion.mjs --sincronizar
            </code>
          </Alert>
        ) : null}

        {grabaciones?.length ? (
          <ul className="divide-y divide-line rounded-card border border-line">
            {grabaciones.map((g, indice) => {
              const situacion = situaciones[indice];
              const estado = ETIQUETA[situacion];
              const estaOcupada = ocupado === g.file_id;
              const deEstaReunion = g.requested_meeting_id === meetingId;

              return (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{g.title}</p>
                    <p className="text-xs text-ink-muted">
                      {g.recorded_at ? new Date(g.recorded_at).toLocaleDateString("es-EC") : "Fecha no consta"}
                      {" · "}
                      {g.seconds ? formatClock(Math.round(g.seconds)) : "duración no consta"}
                      {situacion === "importada" && g.imported_at ? (
                        <> · importada el {new Date(g.imported_at).toLocaleDateString("es-EC")}</>
                      ) : null}
                      {(situacion === "esperando" || situacion === "estancada") && g.requested_at ? (
                        <> · pedida el {new Date(g.requested_at).toLocaleString("es-EC")}</>
                      ) : null}
                    </p>
                    {g.failure_reason ? (
                      <p className="mt-1 text-xs text-danger-600">{g.failure_reason}</p>
                    ) : null}
                    {situacion === "estancada" ? (
                      <p className="mt-1 text-xs text-ink-muted">
                        Pedida hace más de {MINUTOS_PARA_SOSPECHAR} minutos y sin audio todavía: lo
                        más probable es que el agente no se esté ejecutando.
                      </p>
                    ) : null}
                    {situacion === "importada" && deEstaReunion ? (
                      <p className="mt-1 text-xs text-ink-muted">
                        {transcripcionHecha
                          ? "Audio en el almacenamiento privado, con su huella registrada, y su transcripción guardada."
                          : "Audio en el almacenamiento privado, con su huella registrada. Falta pedir la transcripción."}
                      </p>
                    ) : null}
                  </div>

                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={estado.tono}>
                      {situacion === "importada" && deEstaReunion && transcripcionHecha
                        ? ETIQUETA.transcrita.texto
                        : estado.texto}
                    </Badge>

                    {/* Importar: solo si nadie la ha pedido todavía. Es lo que
                        impide una importación duplicada desde la pantalla. */}
                    {situacion === "sin_importar" || situacion === "fallida" ? (
                      <Button
                        size="sm"
                        onClick={() => void pedirImportacion(g.file_id)}
                        disabled={estaOcupada || !g.seconds}
                        title={
                          g.seconds
                            ? "Pide al agente que traiga este audio a esta reunión"
                            : "PLAUD no reporta la duración de esta grabación y sin ella no se puede importar"
                        }
                      >
                        {estaOcupada
                          ? "Pidiendo…"
                          : situacion === "fallida"
                            ? "Volver a pedir"
                            : "Importar a esta reunión"}
                      </Button>
                    ) : null}

                    {/* El paso que faltaba: una grabación importada ofrece
                        continuar, en lugar de dejar la pantalla sin salida. */}
                    {situacion === "importada" && deEstaReunion && !transcripcionHecha ? (
                      <Button
                        size="sm"
                        onClick={() => void pedirTranscripcion(g)}
                        disabled={estaOcupada}
                        title="Transcribe este audio. Consume crédito del proveedor y se pide una sola vez."
                      >
                        {estaOcupada ? "Solicitando…" : "Pedir la transcripción"}
                      </Button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}

        <p className="text-xs text-ink-muted">
          Importar trae el audio al almacenamiento privado y no cuesta nada. <strong>La transcripción
          se pide aparte</strong>, consume crédito del proveedor y se cobra una sola vez por
          grabación, así que no se lanza sola.
        </p>
      </CardBody>
    </Card>
  );
}
