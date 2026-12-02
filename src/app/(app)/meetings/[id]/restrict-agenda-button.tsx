"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";

/**
 * Traslada la agenda sensible al expediente restringido.
 *
 * ## Por qué esto es un botón y no algo automático
 *
 * Decidir qué información es sensible no lo puede hacer el sistema. En la
 * reunión que motivó esto la agenda incluía el nombre de un estudiante junto a
 * su diagnóstico, pero una detección automática fallaría en los dos sentidos:
 * dejaría pasar lo que no reconoce y censuraría lo que no debe. Lo decide quien
 * convocó la reunión.
 *
 * ## Qué pasa al pulsarlo
 *
 * El texto original **no se borra**: pasa a una tabla del esquema privado, que
 * la API de datos no alcanza, con su huella, y el traslado queda auditado. En
 * el campo que circula —y que se imprime en el PDF— queda la descripción
 * general que usted escriba.
 *
 * Es irreversible desde la interfaz a propósito: deshacerlo devolvería los
 * datos de salud al campo público, y eso no debería ser un clic.
 */
export function RestrictAgendaButton({
  meetingId,
  agendaActual,
  yaRestringida,
}: {
  meetingId: string;
  agendaActual: string;
  yaRestringida: boolean;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [descripcion, setDescripcion] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [original, setOriginal] = useState<string | null>(null);

  async function consultarOriginal() {
    setError(null);
    try {
      const respuesta = await fetch(`/api/meetings/${meetingId}/agenda`, { cache: "no-store" });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { agenda?: string; error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo consultar la agenda original.");
      setOriginal(cuerpo.agenda ?? "");
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo consultar la agenda original.");
    }
  }

  async function restringir() {
    setEnviando(true);
    setError(null);
    try {
      const respuesta = await fetch(`/api/meetings/${meetingId}/agenda`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agendaPublica: descripcion }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo restringir la agenda.");
      setAbierto(false);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo restringir la agenda.");
    } finally {
      setEnviando(false);
    }
  }

  if (yaRestringida) {
    return (
      <Alert tone="verified" title="La agenda completa consta como evidencia restringida">
        <p>
          Lo que se ve arriba y lo que se imprime en el PDF es la descripción general. El orden del
          día original se conserva íntegro en el expediente protegido, con su huella de integridad, y
          cada consulta queda registrada.
        </p>
        {original === null ? (
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => void consultarOriginal()}>
            Consultar el original (queda registrado)
          </Button>
        ) : (
          <p className="mt-3 whitespace-pre-wrap rounded-card bg-white/60 px-3 py-2 text-sm">
            {original}
          </p>
        )}
        {error ? <p className="mt-2 text-sm text-danger-600">{error}</p> : null}
      </Alert>
    );
  }

  if (!agendaActual.trim()) return null;

  return (
    <div className="space-y-3">
      {!abierto ? (
        <Alert tone="review" title="¿La agenda contiene datos personales o de salud?">
          <p>
            El orden del día se imprime en el PDF que circula por la institución y lo puede leer
            cualquier perfil del centro. Si menciona a estudiantes, familias o diagnósticos, puede
            trasladarlo al expediente restringido y dejar circulando una descripción general.{" "}
            <strong>El original se conserva, no se borra.</strong>
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => setAbierto(true)}>
            Restringir la agenda
          </Button>
        </Alert>
      ) : (
        <div className="space-y-3 rounded-card border border-line px-4 py-4">
          <p className="text-sm font-medium text-ink">Restringir el orden del día</p>

          <div>
            <p className="text-xs font-medium text-ink-muted">Agenda actual, que dejará de circular</p>
            <p className="mt-1 whitespace-pre-wrap rounded-card bg-surface px-3 py-2 text-sm text-ink">
              {agendaActual}
            </p>
          </div>

          <Field
            label="Descripción general que circulará en su lugar"
            htmlFor="agenda-publica"
            hint="Debe seguir siendo un orden del día útil: enumere los temas sin los datos identificables."
          >
            <Textarea
              id="agenda-publica"
              rows={4}
              value={descripcion}
              onChange={(evento) => setDescripcion(evento.target.value)}
              placeholder={
                "1. Plan lector. 2. Acompañamiento de estudiantes que requieren apoyo " +
                "(detalle en expediente restringido). 3. Admisiones."
              }
            />
          </Field>

          {error ? (
            <Alert tone="danger" title="No se pudo completar la operación">
              {error}
            </Alert>
          ) : null}

          <Alert tone="info" title="Esto no se puede deshacer desde la aplicación">
            Deshacerlo devolvería los datos al campo que circula, y eso no debería ser un clic. El
            original quedará consultable por usted, con registro de cada acceso.
          </Alert>

          <span className="flex flex-wrap gap-2">
            <Button onClick={() => void restringir()} disabled={enviando || descripcion.trim().length < 10}>
              {enviando ? "Trasladando…" : "Trasladar y dejar la descripción general"}
            </Button>
            <Button variant="secondary" onClick={() => setAbierto(false)} disabled={enviando}>
              Cancelar
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
