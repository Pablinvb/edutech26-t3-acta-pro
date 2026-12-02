"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";

interface PersonaNueva {
  display_name: string;
  position_title: string;
  department: string;
  required_signer: boolean;
}

const NUEVA: PersonaNueva = {
  display_name: "",
  position_title: "",
  department: "",
  required_signer: true,
};

/**
 * Abre la rectificación de un acta firmada.
 *
 * ## Qué es y qué no es
 *
 * **No es reabrir el acta.** Reabrir deshace: devuelve el acta a borrador y
 * revoca sus firmas, y por eso la aplicación se niega a reabrir una que ya
 * tiene firmas o PDF definitivo. Esa negativa sigue en pie.
 *
 * Rectificar no deshace nada. La versión firmada se queda exactamente como
 * está —sellada, con sus firmas y su huella— y al lado nace una versión nueva
 * que dice qué se corrige y por qué. Las dos conviven en el expediente, que es
 * como un órgano colegiado corrige un acta en papel.
 *
 * ## Por qué el motivo es obligatorio
 *
 * Porque una segunda versión sin explicación deja a quien la lea sin saber si
 * corrige un error material, incorpora a alguien que faltaba o cambia el fondo
 * de lo acordado. El motivo queda en el acta y en la auditoría.
 */
export function RectifyButton({
  minutesId,
  version,
  firmas,
}: {
  minutesId: string;
  version: number;
  /** Cuántas firmas tiene la versión actual: se dice que no se reutilizan. */
  firmas: number;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [personas, setPersonas] = useState<PersonaNueva[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rectificar() {
    setEnviando(true);
    setError(null);
    try {
      const respuesta = await fetch(`/api/minutes/${minutesId}/rectify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: motivo.trim(),
          additional: personas
            .filter((p) => p.display_name.trim())
            .map((p) => ({
              display_name: p.display_name.trim(),
              position_title: p.position_title.trim() || undefined,
              department: p.department.trim() || undefined,
              required_signer: p.required_signer,
            })),
        }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as {
        minutes_id?: string;
        error?: string;
      };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo abrir la rectificación.");

      setAbierto(false);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo abrir la rectificación.");
    } finally {
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <Alert tone="info" title="¿Hay que corregir esta acta?">
        <p>
          La versión {version} está firmada y archivada. Si falta incorporar a alguien o hay que
          corregir el contenido, se emite una <strong>versión rectificatoria</strong>: la original
          se conserva intacta con sus {firmas} firma(s) y su PDF, y la nueva explica qué se corrige.
        </p>
        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setAbierto(true)}>
          Rectificar acta
        </Button>
      </Alert>
    );
  }

  return (
    <div className="space-y-4 rounded-card border border-line px-4 py-4">
      <p className="text-sm font-medium text-ink">Rectificar el acta (versión {version})</p>

      <Alert tone="review" title="Lo que va a ocurrir">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            La versión {version} <strong>no cambia</strong>: sus {firmas} firma(s), su PDF y su
            huella quedan como están.
          </li>
          <li>
            Nace la versión {version + 1} en borrador, con el contenido de la actual y su propio
            listado de firmantes.
          </li>
          <li>
            <strong>Ninguna firma se reutiliza.</strong> Las personas que firmen la nueva versión
            vuelven a firmarla, incluidas las que ya firmaron la anterior.
          </li>
          <li>Quien no estuvo en la sesión se distinguirá así en el PDF.</li>
        </ul>
      </Alert>

      <Field
        label="Motivo de la rectificación"
        htmlFor="motivo-rectificacion"
        hint="Queda en el acta y en la auditoría. Mínimo diez caracteres."
      >
        <Textarea
          id="motivo-rectificacion"
          rows={3}
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          placeholder="Se incorporan dos directivos que debían suscribir el acta y fueron omitidos en la convocatoria."
        />
      </Field>

      <div className="space-y-3">
        <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-ink">
          <span>
            Personas que se incorporan
            <span className="ml-2 text-xs font-normal text-ink-muted">
              opcional · los firmantes actuales ya se copian solos
            </span>
          </span>
          <Button variant="secondary" size="sm" onClick={() => setPersonas((p) => [...p, { ...NUEVA }])}>
            Añadir participante
          </Button>
        </p>

        {personas.map((persona, indice) => {
          const cambiar = (parche: Partial<PersonaNueva>) =>
            setPersonas((p) => p.map((x, i) => (i === indice ? { ...x, ...parche } : x)));
          return (
            <div key={indice} className="grid gap-3 rounded-card border border-line px-4 py-3 sm:grid-cols-3">
              <Field label="Nombre" htmlFor={`nombre-${indice}`}>
                <Input
                  id={`nombre-${indice}`}
                  value={persona.display_name}
                  onChange={(evento) => cambiar({ display_name: evento.target.value })}
                />
              </Field>
              <Field label="Cargo" htmlFor={`cargo-${indice}`}>
                <Input
                  id={`cargo-${indice}`}
                  value={persona.position_title}
                  onChange={(evento) => cambiar({ position_title: evento.target.value })}
                />
              </Field>
              <Field label="Departamento" htmlFor={`depto-${indice}`}>
                <Input
                  id={`depto-${indice}`}
                  value={persona.department}
                  onChange={(evento) => cambiar({ department: evento.target.value })}
                />
              </Field>
              <label className="flex items-center gap-2 text-xs text-ink-muted sm:col-span-2">
                <input
                  type="checkbox"
                  checked={persona.required_signer}
                  onChange={(evento) => cambiar({ required_signer: evento.target.checked })}
                />
                Firma obligatoria de la versión rectificatoria
              </label>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPersonas((p) => p.filter((_, i) => i !== indice))}
              >
                Quitar
              </Button>
            </div>
          );
        })}
      </div>

      {error ? (
        <Alert tone="danger" title="No se pudo completar la operación">
          {error}
        </Alert>
      ) : null}

      <span className="flex flex-wrap gap-2">
        <Button onClick={() => void rectificar()} disabled={enviando || motivo.trim().length < 10}>
          {enviando ? "Abriendo…" : `Abrir la versión ${version + 1}`}
        </Button>
        <Button variant="secondary" onClick={() => setAbierto(false)} disabled={enviando}>
          Cancelar
        </Button>
      </span>
    </div>
  );
}
