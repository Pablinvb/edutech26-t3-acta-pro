"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Subir un archivo de audio ya grabado.
 *
 * Reutiliza la ruta de recuperación de transcripción, que es la que ya
 * transcribe una grabación completa y está probada. No se duplica el camino:
 * una segunda forma de hacer lo mismo es una segunda forma de que falle.
 *
 * El tope son 4 MB y no es un número elegido: una función de Netlify admite 6
 * MB de cuerpo y codifica el binario en base64, lo que añade cerca de un 30 %.
 * Pasado eso la plataforma rechaza la petición **antes** de que llegue al
 * código, de modo que sin esta comprobación el mensaje sería un error de red
 * sin explicación.
 */
const TOPE_BYTES = 4_000_000;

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
      if (archivo.size > TOPE_BYTES) {
        setError(
          `El archivo mide ${(archivo.size / 1_000_000).toFixed(1)} MB y el máximo por esta vía es 4 MB. ` +
            "Para grabaciones más largas, use el micrófono del equipo: su recuperación sube el audio al almacenamiento privado.",
        );
        return;
      }
      const tipo = (archivo.type || "audio/webm").split(";")[0];
      if (!FORMATOS.includes(tipo)) {
        setError(`El formato ${tipo || "desconocido"} no está admitido.`);
        return;
      }
    }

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
      else if (archivo) formulario.append("audio", archivo, archivo.name);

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
          Para una reunión que ya se grabó con otro medio. Se transcribe completa y pasa a la
          asignación de hablantes, igual que una grabación hecha aquí.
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
            {enviando ? "Transcribiendo…" : "Transcribir el archivo"}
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
