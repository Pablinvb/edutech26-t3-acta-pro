"use client";

import { useCallback, useEffect, useState } from "react";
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
 * ## Qué no hace
 *
 * **No inventa grabaciones.** Si el catálogo está vacío, lo dice y explica qué
 * hacer. Y no transcribe: importar trae el audio, y la transcripción se pide
 * aparte, porque cuesta dinero.
 */
export function PlaudRecordingsPanel({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const [grabaciones, setGrabaciones] = useState<Grabacion[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState<string | null>(null);

  const consultar = useCallback(async () => {
    try {
      const respuesta = await fetch("/api/plaud/catalogue", { cache: "no-store" });
      if (!respuesta.ok) {
        const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
        throw new Error(cuerpo.error ?? "No se pudo consultar el catálogo.");
      }
      const datos = (await respuesta.json()) as { recordings: Grabacion[] };
      setError(null);
      setGrabaciones(datos.recordings);
    } catch (fallo) {
      setGrabaciones(null);
      setError(fallo instanceof Error ? fallo.message : "No se pudo consultar el catálogo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void consultar(); }, 0);
    return () => window.clearTimeout(timer);
  }, [consultar]);

  async function pedirImportacion(fileId: string) {
    setPidiendo(fileId);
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
        "Importación solicitada. El agente traerá el audio la próxima vez que se ejecute en el equipo " +
          "donde está su sesión de PLAUD.",
      );
      await consultar();
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo pedir la importación.");
    } finally {
      setPidiendo(null);
    }
  }

  const ultimaSincronizacion = grabaciones?.reduce<string | null>(
    (reciente, g) => (!reciente || g.synced_at > reciente ? g.synced_at : reciente),
    null,
  );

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
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-4">
        <Alert tone="info" title="Esta lista la publica el agente de su equipo">
          <p>
            PLAUD no permite que un servidor consulte una cuenta personal, así que lo que ve aquí es
            lo que el agente local sincronizó. <strong>No es audio Bluetooth en vivo.</strong> Una
            grabación más nueva que la última sincronización todavía no aparecerá.
          </p>
        </Alert>

        {error ? (
          <Alert tone="danger" title="No se pudo completar la operación">
            {error}
          </Alert>
        ) : null}
        {aviso ? <Alert tone="verified" title="Solicitado">{aviso}</Alert> : null}

        {cargando && grabaciones === null ? <p className="text-sm text-ink-muted">Consultando…</p> : null}

        {grabaciones !== null && grabaciones.length === 0 ? (
          <Alert tone="review" title="Todavía no hay grabaciones sincronizadas">
            <p>
              No se inventa ninguna lista: su catálogo está vacío. Ejecute el agente en el equipo
              donde tiene iniciada la sesión del CLI de PLAUD:
            </p>
            <code className="mt-2 block rounded bg-white/60 px-2 py-1 font-mono text-xs">
              node scripts/plaud-cloud-agent.mjs --sincronizar
            </code>
          </Alert>
        ) : null}

        {grabaciones?.length ? (
          <ul className="divide-y divide-line rounded-card border border-line">
            {grabaciones.map((g) => {
              const importada = Boolean(g.capture_session_id);
              const pedida = Boolean(g.requested_meeting_id) && !importada;
              const paraOtraReunion = pedida && g.requested_meeting_id !== meetingId;

              const estado: { texto: string; tono: BadgeTone } = importada
                ? { texto: "Importada", tono: "verified" }
                : g.failure_reason
                  ? { texto: "Falló", tono: "danger" }
                  : paraOtraReunion
                    ? { texto: "Pedida en otra reunión", tono: "review" }
                    : pedida
                      ? { texto: "Esperando al agente", tono: "info" }
                      : { texto: "Sin importar", tono: "neutral" };

              return (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{g.title}</p>
                    <p className="text-xs text-ink-muted">
                      {g.recorded_at ? new Date(g.recorded_at).toLocaleDateString("es-EC") : "Fecha no consta"}
                      {" · "}
                      {g.seconds ? formatClock(Math.round(g.seconds)) : "duración no consta"}
                      {importada && g.imported_at ? (
                        <> · importada el {new Date(g.imported_at).toLocaleDateString("es-EC")}</>
                      ) : null}
                    </p>
                    {g.failure_reason ? (
                      <p className="mt-1 text-xs text-danger-600">{g.failure_reason}</p>
                    ) : null}
                  </div>

                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={estado.tono}>{estado.texto}</Badge>
                    {!importada && !pedida ? (
                      <Button
                        size="sm"
                        onClick={() => void pedirImportacion(g.file_id)}
                        disabled={pidiendo === g.file_id || !g.seconds}
                        title={
                          g.seconds
                            ? "Pide al agente que traiga este audio a esta reunión"
                            : "PLAUD no reporta la duración de esta grabación y sin ella no se puede importar"
                        }
                      >
                        {pidiendo === g.file_id ? "Pidiendo…" : "Importar a esta reunión"}
                      </Button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}

        <p className="text-xs text-ink-muted">
          Importar trae el audio al almacenamiento privado. <strong>La transcripción se pide
          aparte</strong> y consume crédito del proveedor, así que no se lanza sola.
        </p>
      </CardBody>
    </Card>
  );
}
