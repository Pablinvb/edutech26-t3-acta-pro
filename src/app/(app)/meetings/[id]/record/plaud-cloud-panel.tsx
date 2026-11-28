"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface Capture { id: string; state: string; hasAudio: boolean; hasProvider: boolean }
interface Recording { id: string; title: string; date: string | null; seconds: number | null; capture: Capture | null }
type Operation = "list" | "import" | "transcribe" | null;

function status(capture: Capture | null) {
  if (!capture) return "Disponible en PLAUD";
  if (capture.state === "completed") return "Transcrita";
  if (capture.state === "failed") return "Requiere revisión";
  if (capture.hasProvider) return "Transcripción solicitada";
  return capture.hasAudio ? "Importada" : "Importación iniciada";
}
function duration(seconds: number | null) {
  if (!seconds) return "Duración no disponible";
  return seconds < 60 ? seconds + " s" : Math.floor(seconds / 60) + " min " + seconds % 60 + " s";
}

export function PlaudCloudPanel({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [selected, setSelected] = useState("");
  const [seconds, setSeconds] = useState("");
  const [consent, setConsent] = useState(false);
  const [page, setPage] = useState(0);
  const [next, setNext] = useState(false);
  const [busy, setBusy] = useState<Operation>("list");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const row = recordings.find(r => r.id === selected);

  const cloud = useCallback(async (parameters: object, signal?: AbortSignal) => {
    const res = await fetch("/api/plaud-cloud", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ meetingId, ...parameters }), cache: "no-store", signal });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "No se pudo contactar con el puente.");
    return data;
  }, [meetingId]);
  function failure(error: unknown) {
    setError(error instanceof Error ? error.message : "No se completó la operación.");
  }
  useEffect(() => {
    const controller = new AbortController();
    cloud({ action: "list", page: 1 }, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setRecordings(data.recordings); setPage(1); setNext(data.hasNext);
    }).catch(e => { if (!controller.signal.aborted) failure(e); })
      .finally(() => { if (!controller.signal.aborted) setBusy(null); });
    return () => controller.abort();
  }, [cloud]);

  async function list(number: number) {
    setBusy("list"); setError(""); setNotice("");
    try {
      const data = await cloud({ action: "list", page: number });
      setRecordings(data.recordings); setPage(number); setNext(data.hasNext);
      setSelected(""); setConsent(false);
    } catch (e) { failure(e); } finally { setBusy(null); }
  }
  function select(record: Recording) {
    setSelected(record.id); setSeconds(record.seconds ? String(record.seconds) : "");
    setConsent(false); setError(""); setNotice("");
  }
  async function upload() {
    if (!row || row.capture || !consent) return;
    setBusy("import"); setError(""); setNotice("");
    try {
      const data = await cloud({ action: "import", fileId: row.id, seconds: Number(seconds), consent });
      setRecordings(items => items.map(r => r.id === row.id ? { ...r, capture: {
        id: data.sessionId, hasAudio: true, hasProvider: false, state: "transcribing" } } : r));
      setNotice("Audio importado. Tamaño y SHA-256 verificados en el almacenamiento privado.");
    } catch (e) { failure(e); } finally { setBusy(null); }
  }
  async function transcribe() {
    if (!row?.capture || !window.confirm("¿Autorizar una transcripción de esta grabación con Deepgram? Puede consumir créditos.")) return;
    setBusy("transcribe"); setError(""); setNotice("");
    try {
      const res = await fetch("/api/capture/sessions/" + row.capture.id + "/transcription", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proveedor: "deepgram" }) });
      const data = await res.json();
      if (!res.ok || !data.intervenciones) throw new Error(data.error || "Revisa el resultado antes de continuar.");
      router.push("/meetings/" + meetingId + "/speakers");
    } catch (e) { failure(e); } finally {
      // También ante respuesta perdida, consultar el historial antes de ofrecer otra llamada.
      setRecordings(items => items.map(r => r.id === row.id && r.capture ? { ...r, capture: { ...r.capture, hasProvider: true } } : r));
      setBusy(null);
    }
  }
  return <Card>
    <CardHeader><CardTitle>Grabaciones de PLAUD Cloud</CardTitle>
      <CardDescription>Sincroniza el NotePin en la aplicación PLAUD y selecciona aquí la grabación de esta reunión.</CardDescription></CardHeader>
    <CardBody className="space-y-4">
      <Button variant="secondary" disabled={!!busy} onClick={() => void list(page || 1)}>
        {busy === "list" ? "Consultando PLAUD…" : page ? "Actualizar grabaciones" : "Buscar grabaciones"}
      </Button>
      {page > 0 && !recordings.length && <p>Sin grabaciones en esta página. Comprueba la sincronización en la app de PLAUD.</p>}
      {recordings.length > 0 && <fieldset disabled={!!busy} className="space-y-2">
        <legend className="sr-only">Grabación para esta reunión</legend>
        {recordings.map(r => <label key={r.id} className={`flex cursor-pointer items-center gap-3 rounded-card border p-3 ${selected === r.id ? "border-brand-500 bg-brand-50" : "border-line"}`}>
          <input type="radio" name="plaud-recording" checked={selected === r.id} onChange={() => select(r)} />
          <span className="min-w-0"><strong className="block break-words">{r.title}</strong>
            <span className="text-sm text-ink-muted">{r.date || "Fecha no disponible"} · {duration(r.seconds)} · {status(r.capture)}</span></span>
        </label>)}
      </fieldset>}
      {(page > 1 || next) && <div className="flex items-center gap-3">
        <Button variant="secondary" disabled={!!busy || page <= 1} onClick={() => void list(page - 1)}>Anterior</Button>
        <span>Página {page}</span>
        <Button variant="secondary" disabled={!!busy || !next} onClick={() => void list(page + 1)}>Siguiente</Button>
      </div>}
      {row && !row.capture && <div className="space-y-3">
        <label className="block text-sm">Duración en segundos {row.seconds ? "(aproximada según PLAUD)" : "(consulta el audio en PLAUD)"}
          <input type="number" min="0.001" max="43200" step="any" disabled={!!busy} value={seconds} onChange={e => setSeconds(e.target.value)}
            className="ml-2 w-28 rounded-card border border-line px-2 py-1" /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={!!busy} checked={consent} onChange={e => setConsent(e.target.checked)} />
          Confirmo que este audio corresponde a la reunión y que todos sus participantes dieron su consentimiento.</label>
        <Button disabled={!!busy || !consent || !(Number(seconds) > 0 && Number(seconds) <= 43200)} onClick={() => void upload()}>
          {busy === "import" ? "Transfiriendo y verificando…" : "Importar audio sin coste"}</Button>
      </div>}
      {row?.capture?.state === "transcribing" && row.capture.hasAudio && !row.capture.hasProvider &&
        <Button variant="secondary" disabled={!!busy} onClick={() => void transcribe()}>
          {busy === "transcribe" ? "Transcribiendo…" : "Transcribir con Deepgram (puede consumir créditos)"}</Button>}
      {row?.capture?.state === "completed" && <Button variant="secondary" disabled={!!busy} onClick={async () => {
        if (!row.capture) return;
        setBusy("transcribe"); setError("");
        try {
          const response = await fetch("/api/capture/sessions/" + row.capture.id + "/transcription", { cache: "no-store" });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "No se pudo comprobar la transcripción.");
          if (result.estado !== "completed" || !(result.intervenciones > 0)) {
            throw new Error("La captura no contiene intervenciones transcritas. Revisa el audio antes de continuar.");
          }
          router.push("/meetings/" + meetingId + "/speakers");
          router.refresh();
        } catch (e) { failure(e); } finally { setBusy(null); }
      }}>Ver hablantes</Button>}
      {busy === "import" && <div role="status"><progress aria-label="Importación en curso" /> Descargando el original y comprobando la copia privada…</div>}
      <div aria-live="polite">{notice && <Alert tone="info" title="Importación completada">{notice}</Alert>}
        {error && <Alert tone="danger" title="No se pudo continuar">{error}</Alert>}</div>
    </CardBody>
  </Card>;
}
