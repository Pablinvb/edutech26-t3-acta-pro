"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Recorder } from "@/app/(app)/meetings/[id]/record/recorder";
import { PlaudPanel, type EstadoVinculacion } from "@/app/(app)/meetings/[id]/record/plaud-panel";
import { PlaudCloudPanel } from "./plaud-cloud-panel";
import { FilePanel } from "@/app/(app)/meetings/[id]/record/file-panel";
import type { CapacidadesCaptura, FuenteCaptura } from "@/lib/transcription/sources";

/**
 * Selector de fuente de captura.
 *
 * Las tres fuentes no son intercambiables y la pantalla no finge que lo sean:
 * cada opción dice si está disponible y, cuando no lo está, por qué. Una opción
 * gris sin explicación obliga a quien la mira a adivinar si falta una
 * credencial, un permiso del navegador o un aparato, y eso es tiempo perdido
 * delante de una familia esperando.
 *
 * La opción no disponible se puede seleccionar igualmente, a propósito: así se
 * puede leer el motivo completo en lugar de solo intuirlo por el color.
 */
export function CaptureSource({
  meetingId,
  fuentes,
  localCloud,
  cloudEnabled,
  vinculacion,
  liveTranscriptionAvailable,
  demoModeAvailable,
}: {
  meetingId: string;
  fuentes: CapacidadesCaptura[];
  localCloud: boolean;
  cloudEnabled: boolean;
  vinculacion: EstadoVinculacion;
  liveTranscriptionAvailable: boolean;
  demoModeAvailable: boolean;
}) {
  const [showBluetooth, setShowBluetooth] = useState(false);
  const [fuente, setFuente] = useState<FuenteCaptura>(
    localCloud ? "plaud" : fuentes.find((f) => f.disponible)?.fuente ?? "microfono",
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>¿Cómo se va a capturar esta reunión?</CardTitle>
          <CardDescription>
            Elija la fuente antes de empezar. La transcripción se guarda igual en los tres casos.
          </CardDescription>
        </CardHeader>
        <CardBody>
          <div role="radiogroup" aria-label="Fuente de captura" className="grid gap-3 sm:grid-cols-3">
            {fuentes.map((opcion) => {
              const cloud = localCloud && opcion.fuente === "plaud";
              const activa = opcion.fuente === fuente;
              return (
                <button
                  key={opcion.fuente}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  onClick={() => setFuente(opcion.fuente)}
                  className={[
                    "rounded-card border px-4 py-3 text-left transition",
                    activa ? "border-brand-500 bg-brand-50" : "border-line hover:border-brand-300",
                  ].join(" ")}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{cloud ? "PLAUD Cloud" : opcion.etiqueta}</span>
                    <Badge tone={(cloud ? cloudEnabled : opcion.disponible) ? "verified" : "neutral"}>
                      {cloud ? (cloudEnabled ? "Vinculado" : "Sin vincular") : opcion.disponible ? "Disponible" : "No disponible"}
                    </Badge>
                  </span>
                  <span className="mt-1 block text-xs text-ink-muted">
                    {cloud ? "Grabaciones sincronizadas del NotePin 880" : opcion.motivo ?? (opcion.enVivo ? "Transcribe durante la reunión." : "Transcribe al terminar.")}
                  </span>
                </button>
              );
            })}
          </div>
        </CardBody>
      </Card>

      {fuente === "microfono" ? (
        <Recorder
          meetingId={meetingId}
          liveTranscriptionAvailable={liveTranscriptionAvailable}
          demoModeAvailable={demoModeAvailable}
        />
      ) : null}

      {fuente === "plaud" && (localCloud ? <>
        {cloudEnabled ? <PlaudCloudPanel key={meetingId} meetingId={meetingId} /> : <Card>
          <CardHeader><CardTitle>Vincula tu cuenta PLAUD</CardTitle>
            <CardDescription>Pide al administrador de este equipo que vincule tu perfil docente con tu propia sesión de PLAUD. Una vez vinculada, tus grabaciones sincronizadas aparecerán aquí.</CardDescription>
          </CardHeader>
        </Card>}
        <details onToggle={event => setShowBluetooth(event.currentTarget.open)}><summary className="cursor-pointer text-sm">Otros dispositivos y captura Bluetooth</summary>
          {showBluetooth && <PlaudPanel meetingId={meetingId} vinculacion={vinculacion} />}
        </details>
      </> : <PlaudPanel meetingId={meetingId} vinculacion={vinculacion} />)}

      {fuente === "archivo" ? (
        <FilePanel meetingId={meetingId} demoModeAvailable={demoModeAvailable} />
      ) : null}
    </div>
  );
}
