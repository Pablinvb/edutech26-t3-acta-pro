"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { appendRecoveryAudio, MAX_PRIVATE_BYTES } from "@/lib/transcription/upload-audio";

const FORMATOS = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"];

export function FilePanel({
  meetingId,
  demoModeAvailable,
}: {
  meetingId: string;
  demoModeAvailable: boolean;
}) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function enviar(opciones: { demo?: boolean } = {}) {
    setError(null);
    setAviso(null);

    if (!opciones.demo) {
      if (!archivo) {
        setError("Elija un archivo de audio.");
        return;
      }
      if (archivo.size === 0) {
        setError("El archivo está vacío.");
        return;
      }
      if (archivo.size > MAX_PRIVATE_BYTES) {
        setError("El almacenamiento privado admite hasta 50 MiB por archivo.");
        return;
      }
      const tipo = (archivo.type || "audio/webm").split(";")[0];
      if (!FORMATOS.includes(tipo)) {
        setError(`El formato ${tipo || "desconocido"} no está admitido.`);
        return;
      }
    }

    if (!opciones.demo && !window.confirm("¿Autorizar la transcripción con Deepgram? Puede consumir créditos.")) return;
    setEnviando(true);
    try {
      // La reunión tiene que pasar por `recording` para llegar a `processing`:
      // es la misma máquina de estados que vigila la grabación con micrófono, y
      // no se esquiva por subir un archivo.
      for (const action of ["start", "stop"]) {
        await fetch(`/api/meetings/${meetingId}/recording`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        }).catch(() => undefined);
      }

      const formulario = new FormData();
      formulario.append("meetingId", meetingId);
      if (opciones.demo) formulario.append("source", "demo");
      else if (archivo) await appendRecoveryAudio(formulario, meetingId, archivo, archivo.name);

      const respuesta = await fetch("/api/transcriptions/recover", {
        method: "POST",
        body: formulario,
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as {
        error?: string;
        simulated?: boolean;
        segments?: unknown[];
      };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo transcribir el archivo.");

      setAviso(
        cuerpo.simulated
          ? "Se cargó la transcripción de demostración. No proviene de ningún audio."
          : `Transcripción guardada: ${cuerpo.segments?.length ?? 0} intervenciones.`,
      );
      router.push(`/meetings/${meetingId}/speakers`);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo transcribir el archivo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Subir un archivo de audio</CardTitle>
        <CardDescription>
          Para audio guardado en este equipo (hasta 50 MiB). Para una grabación sincronizada del NotePin, elige PLAUD Cloud.
        </CardDescription>
      </CardHeader>
      <CardBody className="space-y-4">
        <input
          ref={entrada}
          type="file"
          accept={FORMATOS.join(",")}
          onChange={(evento) => {
            setArchivo(evento.target.files?.[0] ?? null);
            setError(null);
          }}
          className="block w-full rounded-card border border-line px-3 py-2 text-sm text-ink file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-sm file:text-brand-700"
        />

        {archivo ? (
          <p className="text-xs text-ink-muted">
            {archivo.name} · {(archivo.size / 1_000_000).toFixed(2)} MB
          </p>
        ) : null}

        {error ? <Alert tone="danger" title="No se pudo continuar">{error}</Alert> : null}
        {aviso ? <Alert tone="verified" title="Listo">{aviso}</Alert> : null}

        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void enviar()} disabled={enviando || !archivo}>
            {enviando ? "Procesando archivo…" : "Transcribir archivo con Deepgram"}
          </Button>
          {demoModeAvailable ? (
            <Button variant="secondary" onClick={() => void enviar({ demo: true })} disabled={enviando}>
              Usar transcripción de demostración
            </Button>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}
