"use client";

import { useCallback, useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CaptureState } from "@/lib/capture/state";
import { formatClock } from "@/lib/utils";
import { PlaudCloudPanel } from "@/app/(app)/meetings/[id]/record/plaud-cloud-panel";

export interface EstadoVinculacion {
  puedeVincular: boolean;
  credenciales: boolean;
  modelosDocumentados: string[];
  detalle: string;
}

interface SesionCaptura {
  id: string;
  state: CaptureState;
  device_model: string | null;
  provider: string | null;
  audio_sha256: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

const ETIQUETA: Record<CaptureState, string> = {
  disconnected: "Sin conectar",
  connecting: "Conectando…",
  connected: "Dispositivo conectado",
  recording: "Grabando",
  transferring: "Transfiriendo el audio",
  transcribing: "Transcribiendo",
  completed: "Transcripción guardada",
  failed: "La captura falló",
};

const TONO: Record<CaptureState, BadgeTone> = {
  disconnected: "neutral",
  connecting: "info",
  connected: "verified",
  recording: "danger",
  transferring: "info",
  transcribing: "ai",
  completed: "verified",
  failed: "danger",
};

/**
 * Estado de una captura con dispositivo PLAUD.
 *
 * ## Lo que este panel no hace
 *
 * **No simula una conexión.** No hay modo demostración aquí, ni un dispositivo
 * de ejemplo, ni un botón que ponga la pantalla en «grabando» para que se vea
 * bonito. Mientras no haya un dispositivo autorizado de verdad, los controles
 * de grabación física están deshabilitados y el panel dice exactamente qué
 * falta.
 *
 * La tentación de lo contrario es real: una pantalla con el aparato
 * «conectado» y una barra de progreso avanzando se enseña mucho mejor. Pero
 * quien la viera concluiría que el dispositivo funciona, y hoy eso no se sabe.
 *
 * ## Lo que sí hace
 *
 * Refleja la sesión de captura real cuando existe —estado, duración,
 * transferencia, transcripción, error— consultándola al servidor. Cuando no
 * existe, lo dice en lugar de inventarse una.
 */
export function PlaudPanel({
  cloudEnabled,
  meetingId,
  vinculacion,
}: {
  cloudEnabled: boolean;
  meetingId: string;
  vinculacion: EstadoVinculacion;
}) {
  const [sesion, setSesion] = useState<SesionCaptura | null>(null);
  const [medidoEn, setMedidoEn] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const consultar = useCallback(async () => {
    try {
      const respuesta = await fetch(`/api/capture/sessions?meetingId=${meetingId}`, {
        cache: "no-store",
      });
      if (!respuesta.ok) {
        // Una consulta fallida no se enseña como un fallo de la captura: son
        // cosas distintas y confundirlas haría pensar que el aparato falló.
        setSesion(null);
        return;
      }
      const datos = (await respuesta.json()) as { session: SesionCaptura | null };
      setSesion(datos.session);
      setMedidoEn(Date.now());
    } finally {
      setCargando(false);
    }
  }, [meetingId]);

  useEffect(() => {
    void consultar();
  }, [consultar]);

  // Solo se consulta en bucle cuando hay algo en marcha. Preguntar cada cinco
  // segundos por una captura que no existe es gasto sin nada que mostrar.
  const enCurso =
    sesion !== null && !["completed", "failed", "disconnected"].includes(sesion.state);

  useEffect(() => {
    if (!enCurso) return;
    const temporizador = setInterval(() => void consultar(), 5000);
    return () => clearInterval(temporizador);
  }, [enCurso, consultar]);

  /**
   * La duración se deriva de la hora que dio el servidor, y se refresca al
   * ritmo de las consultas: cada cinco segundos, no cada segundo.
   *
   * Un cronómetro local avanzando suave quedaría mejor, pero aquí el navegador
   * **no está grabando** —graba el dispositivo— así que una cuenta propia
   * sería precisión inventada, y encima se desviaría en cuanto la pestaña
   * pasara a segundo plano y el navegador frenara sus temporizadores.
   */
  const segundos =
    sesion?.state === "recording" && medidoEn !== null
      ? Math.max(0, Math.round((medidoEn - new Date(sesion.updated_at).getTime()) / 1000))
      : 0;

  async function cancelar() {
    if (!sesion) return;
    setError(null);
    const respuesta = await fetch(`/api/capture/sessions/${sesion.id}`, { method: "DELETE" });
    if (!respuesta.ok) {
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      setError(cuerpo.error ?? "No se pudo cancelar la captura.");
      return;
    }
    await consultar();
  }

  const estado = sesion?.state ?? "disconnected";

  return (
    <div className="space-y-5">
      {cloudEnabled && <PlaudCloudPanel meetingId={meetingId} />}
      <Card>
      <CardHeader>
        <span className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Dispositivo PLAUD</CardTitle>
          <Badge tone={TONO[estado]}>{ETIQUETA[estado]}</Badge>
        </span>
        <CardDescription>
          El dispositivo se conecta por Bluetooth con la aplicación ACTA PRO Connect. Esta pantalla
          muestra lo que esa aplicación informa; no habla con el aparato.
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-5">
        <Alert tone="info" title="La grabación con dispositivo todavía no se puede iniciar">
          <p>{vinculacion.detalle}</p>
          <p className="mt-2">
            Modelos que la documentación de PLAUD declara soportados:{" "}
            {vinculacion.modelosDocumentados.join(" y ")}. El número de serie del dispositivo
            disponible empieza por <code>880</code>. PLAUD lo identifica como NotePin original y lo excluye de Embedded.
          </p>
        </Alert>

        <dl className="grid gap-3 sm:grid-cols-2">
          <Dato
            titulo="Dispositivo"
            valor={sesion?.device_model ?? "Sin vincular"}
            nota={vinculacion.puedeVincular ? null : "Falta ACTA PRO Connect"}
          />
          <Dato
            titulo="API de PLAUD"
            valor={vinculacion.credenciales ? "Credenciales configuradas" : "Sin credenciales"}
            nota={vinculacion.credenciales ? null : "Requiere acceso de socio"}
          />
          <Dato
            titulo="Grabación"
            valor={estado === "recording" ? formatClock(segundos) : ETIQUETA[estado]}
            nota={estado === "recording" ? "En curso" : null}
          />
          <Dato
            titulo="Transferencia del audio"
            valor={
              sesion?.audio_sha256
                ? "Audio recibido y verificado"
                : estado === "transferring"
                  ? "En curso"
                  : "Sin audio"
            }
            nota={sesion?.audio_sha256 ? "Huella comprobada" : null}
          />
          <Dato
            titulo="Transcripción"
            valor={
              estado === "completed"
                ? "Guardada"
                : estado === "transcribing"
                  ? "En curso"
                  : "Sin solicitar"
            }
            nota={sesion?.provider ? `Proveedor: ${sesion.provider}` : null}
          />
          <Dato
            titulo="Sesión de captura"
            valor={cargando ? "Consultando…" : sesion ? "Abierta" : "Ninguna abierta"}
            nota={sesion ? sesion.id.slice(0, 8) : null}
          />
        </dl>

        {sesion?.failure_reason ? (
          <Alert tone="danger" title="La captura no pudo continuar">
            <p>{sesion.failure_reason}</p>
          </Alert>
        ) : null}

        {error ? <Alert tone="danger" title="No se pudo completar la operación">{error}</Alert> : null}

        <div className="flex flex-wrap gap-3">
          {/*
            Deshabilitados porque no hay conexión real autorizada, y el título
            lo explica al pasar por encima en lugar de dejar el botón mudo.
          */}
          <Button disabled title={vinculacion.detalle}>
            Buscar dispositivo
          </Button>
          <Button variant="secondary" disabled title={vinculacion.detalle}>
            Iniciar grabación en el dispositivo
          </Button>
          {sesion && !["completed", "failed"].includes(sesion.state) ? (
            <Button variant="ghost" onClick={cancelar}>
              Cancelar la captura
            </Button>
          ) : null}
        </div>

        <p className="text-xs text-ink-muted">
          Mientras esto no esté resuelto, la reunión se puede grabar con el micrófono del equipo o
          subiendo un archivo de audio: las dos opciones producen el mismo acta.
        </p>
      </CardBody>
      </Card>
    </div>
  );
}

function Dato({
  titulo,
  valor,
  nota,
}: {
  titulo: string;
  valor: string;
  nota: string | null;
}) {
  return (
    <div className="rounded-card border border-line px-3 py-2">
      <dt className="text-xs uppercase tracking-wide text-ink-muted">{titulo}</dt>
      <dd className="mt-0.5 text-sm font-medium text-ink">{valor}</dd>
      {nota ? <dd className="text-xs text-ink-muted">{nota}</dd> : null}
    </div>
  );
}
