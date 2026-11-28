"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Solo habla con el servicio local en 127.0.0.1. No consulta la cuenta PLAUD
 * desde Netlify ni expone las credenciales OAuth al navegador.
 * La clave temporal vive solo en memoria de este componente.
 */
export function PlaudCloudPanel({ meetingId }: { meetingId: string }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [fileId, setFileId] = useState("");
  const [seconds, setSeconds] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [sessionId, setSessionId] = useState("");

  async function bridge(path: string, body?: unknown) {
    const response = await fetch(`http://127.0.0.1:3190${path}`, {
      method: body ? "POST" : "GET",
      headers: { "x-actapro-bridge-key": key, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: string; ids?: string[]; sessionId?: string; imported?: boolean;
    };
    if (!response.ok) throw new Error(data.error || `El puente devolvió ${response.status}.`);
    return data;
  }

  async function listar() {
    setBusy(true);
    setError("");
    try {
      await bridge("/health");
      const data = await bridge("/recordings");
      setIds(data.ids ?? []);
      setStatus((data.ids ?? []).length
        ? "Grabaciones sincronizadas disponibles en tu cuenta PLAUD."
        : "El puente responde, pero no encontró IDs reconocibles. Revisa la sincronización.");
    } catch {
      setError("No se pudo acceder al puente local. Ejecuta npm run plaud:cloud:bridge, comprueba su origen y escribe la clave temporal que muestra la terminal.");
    } finally {
      setBusy(false);
    }
  }

  async function enviar() {
    setBusy(true);
    setError("");
    try {
      const data = await bridge("/import", {
        meetingId,
        fileId,
        seconds: Number(seconds),
        confirmedConsent: consent,
      });
      if (!data.imported || !data.sessionId) throw new Error("No se confirmó la importación.");
      setSessionId(data.sessionId);
      setStatus("Audio PLAUD guardado en Storage privado. No se ha solicitado transcripción ni generado cargos.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se completó la importación.");
    } finally {
      setBusy(false);
    }
  }

  async function transcribir() {
    if (!sessionId || !window.confirm(
      "¿Autorizas una única transcripción real con Deepgram? Puede consumir créditos. No se repetirá automáticamente."
    )) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/capture/sessions/${sessionId}/transcription`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proveedor: "deepgram" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string; estado?: string; intervenciones?: number;
      };
      if (!res.ok) throw new Error(data.error || "Deepgram rechazó la transcripción.");
      if (data.estado !== "completed" || !data.intervenciones) {
        throw new Error("La transcripción no contiene palabras legibles. No vuelvas a solicitarla sin revisar la captura.");
      }
      router.push(`/meetings/${meetingId}/speakers`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo transcribir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>PLAUD Cloud — NotePin original (880)</CardTitle>
        <CardDescription>
          Importa grabaciones sincronizadas con la app PLAUD. No es audio Bluetooth en vivo.
          El puente se ejecuta en tu ordenador y no se instala en Netlify.
        </CardDescription>
      </CardHeader>
      <CardBody className="space-y-4">
        <label className="block text-sm font-medium">
          Clave temporal del puente (solo permanece en esta pantalla)
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
            className="mt-1 block w-full rounded-card border border-line px-3 py-2" />
        </label>
        <Button variant="secondary" disabled={busy || key.length < 20} onClick={() => void listar()}>
          {busy ? "Consultando…" : "Buscar grabaciones sincronizadas"}
        </Button>
        {ids.length ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">Grabaciones encontradas (selecciona una)</p>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {ids.map((id) => (
                <button key={id} type="button" onClick={() => setFileId(id)}
                  className={`block w-full rounded-card border p-2 text-left text-xs ${fileId === id ? "border-brand-500 bg-brand-50" : "border-line"}`}>
                  {id}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <label className="block text-sm font-medium">
          ID de grabación PLAUD
          <input type="text" value={fileId} onChange={(e) => setFileId(e.target.value.trim())}
            placeholder="f_..." className="mt-1 block w-full rounded-card border border-line px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          Duración real en segundos (verificar en PLAUD)
          <input type="number" min={1} max={43200} step="0.01" value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
            className="mt-1 block w-full rounded-card border border-line px-3 py-2" />
        </label>
        <label className="flex gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          Confirmo que todos los participantes dieron consentimiento y que esta grabación corresponde a esta reunión.
        </label>
        {error ? <Alert tone="danger" title="No se pudo continuar">{error}</Alert> : null}
        {status ? <Alert tone="info" title="Estado del puente">{status}</Alert> : null}
        {sessionId ? <p className="text-xs text-ink-muted">Sesión importada: {sessionId}</p> : null}
        <Button onClick={() => void enviar()}
          disabled={busy || !!sessionId || !consent || !/^f_[a-f0-9]{32}$/.test(fileId) ||
            !Number.isFinite(Number(seconds)) || Number(seconds) <= 0 || Number(seconds) > 43200 ||
            key.length < 20}>
          {busy ? "Importando audio…" : "Importar audio a esta reunión"}
        </Button>
        {sessionId ? (
          <Button variant="secondary" disabled={busy} onClick={() => void transcribir()}>
            Transcribir con Deepgram (requiere confirmación, puede generar coste)
          </Button>
        ) : null}
        <p className="text-xs text-ink-muted">
          La importación no solicita Deepgram. Las transcripciones de pago requieren autorización separada.
          Una importación interrumpida debe revisarse antes de reintentar para evitar duplicados.
        </p>
      </CardBody>
    </Card>
  );
}
