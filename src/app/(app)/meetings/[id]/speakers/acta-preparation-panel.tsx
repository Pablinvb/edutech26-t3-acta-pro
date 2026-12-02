"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import type { ResumenPlaud } from "@/lib/plaud/resumen";

interface Participante {
  id: string;
  display_name: string;
  position_title: string | null;
  required_signer: boolean;
}

type Origen = "resumen_plaud" | "redaccion_humana";

interface Tema {
  titulo: string;
  desarrollo: string;
}

interface Acuerdo {
  descripcion: string;
  /** El texto literal del responsable, sea persona o colectivo. */
  responsable: string;
  /** `false` cuando el responsable sigue siendo un colectivo. */
  responsableAsignado: boolean;
  /** Fecha absoluta, solo si consta. */
  fecha: string;
  /** Lo que se dijo cuando no es una fecha: «jueves», «en enero». */
  fechaTexto: string;
  fechaConfirmada: boolean;
}

const VACIO: Acuerdo = {
  descripcion: "",
  responsable: "",
  responsableAsignado: false,
  fecha: "",
  fechaTexto: "",
  fechaConfirmada: false,
};

/**
 * Apartado C de «Hablantes» y pantalla de creación del acta.
 *
 * ## Las tres formas de que nazca un acta
 *
 * - **Con IA**, desde la transcripción. Es el camino de siempre y sigue estando.
 * - **Desde el resumen de PLAUD**, que es lo que salva una reunión cuya
 *   diarización no sirve para atribuir.
 * - **Redacción propia**, cuando la persona la escribe.
 *
 * Cada una queda registrada como lo que es. Un acta redactada a mano presentada
 * como generada por IA falsea quién responde de su contenido.
 *
 * ## Lo que esta pantalla rellena y lo que deja en blanco
 *
 * Rellena los temas con las secciones del resumen y los acuerdos con sus
 * tareas, porque copiarlos a mano desde doce secciones sería absurdo. **Lo que
 * no hace es completar lo que el resumen no dice.**
 *
 * El resumen atribuye tareas a «dirección» o «equipo directivo», que no son
 * personas: eso entra como responsable **pendiente de asignación**, con su
 * texto literal, y es la persona quien pone un nombre o lo deja pendiente. Y
 * dice «jueves» o «durante la semana», que no son fechas: entra como fecha
 * **pendiente de confirmar**, sin convertirla en un día del calendario.
 *
 * Inventar un nombre o una fecha en un acta es peor que dejarla incompleta: lo
 * incompleto se ve, lo inventado no.
 */
export function ActaPreparationPanel({
  meetingId,
  resumen,
  participantes,
  capturaId,
  plaudFileId,
  iaDisponible,
  yaHayActa,
}: {
  meetingId: string;
  /** Nulo cuando no hay resumen de PLAUD: entonces solo cabe redacción propia. */
  resumen: ResumenPlaud | null;
  participantes: Participante[];
  capturaId: string | null;
  plaudFileId: string | null;
  iaDisponible: boolean;
  /** Si la reunión ya tiene un acta: entonces se edita, no se crea otra. */
  yaHayActa: boolean;
}) {
  const router = useRouter();
  const [origen, setOrigen] = useState<Origen>(resumen ? "resumen_plaud" : "redaccion_humana");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sintesis, setSintesis] = useState(() => resumen?.resumenGeneral ?? "");

  const [temas, setTemas] = useState<Tema[]>(() =>
    (resumen?.secciones ?? []).map((s) => ({
      titulo: s.titulo,
      // Los puntos de la sección se conservan como líneas: son el desarrollo
      // del tema y recortarlos perdería lo que de verdad se trató.
      desarrollo: [...s.parrafos, ...s.puntos.map((p) => "• " + p)].join("\n"),
    })),
  );

  const [acuerdos, setAcuerdos] = useState<Acuerdo[]>(() =>
    (resumen?.tareas ?? []).flatMap((tarea) =>
      tarea.acciones.map((accion) => ({
        descripcion: accion,
        // El responsable, literal, y marcado como lo que es: un colectivo.
        responsable: tarea.responsableMencionado,
        responsableAsignado: false,
        fecha: "",
        fechaTexto: "",
        fechaConfirmada: false,
      })),
    ),
  );

  const [pendientes, setPendientes] = useState("");

  const sinAsignar = acuerdos.filter((a) => !a.responsableAsignado).length;
  const sinFecha = acuerdos.filter((a) => !a.fechaConfirmada).length;

  const nombres = useMemo(() => participantes.map((p) => p.display_name), [participantes]);

  async function guardar() {
    setEnviando(true);
    setError(null);
    try {
      const contenido = {
        summary: sintesis.trim(),
        meeting_reason: null,
        topics: temas
          .filter((t) => t.titulo.trim())
          .map((t) => ({
            title: t.titulo.trim(),
            description: t.desarrollo.trim(),
            // Sin segmentos de respaldo, y eso es lo honesto: este contenido no
            // sale de la transcripción de Deepgram.
            source_segment_ids: [],
          })),
        // Sin `facts`: una afirmación atribuida a alguien necesita evidencia de
        // quién la dijo, y la diarización de esta reunión no la da.
        facts: [],
        agreements: [],
        commitments: acuerdos
          .filter((a) => a.descripcion.trim())
          .map((a) => ({
            description: a.descripcion.trim(),
            responsible: a.responsable.trim() || null,
            responsible_status: a.responsableAsignado
              ? ("asignado" as const)
              : ("pendiente_de_asignacion" as const),
            due_date: a.fechaConfirmada && a.fecha ? a.fecha : null,
            due_date_text: a.fechaTexto.trim() || null,
            due_date_status: a.fechaConfirmada
              ? ("confirmada" as const)
              : ("pendiente_de_confirmar" as const),
            source_segment_ids: [],
          })),
        follow_up: [],
        pending_items: pendientes
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
        contradictions: [],
        language_flags: [],
        review_warnings: [],
      };

      const respuesta = await fetch("/api/minutes/from-source", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          meetingId,
          sourceKind: origen,
          content: contenido,
          // El resumen de partida se conserva como evidencia: permite
          // comprobar después de dónde salió lo que el acta dice.
          sourceText: origen === "resumen_plaud" ? (resumen?.resumenGeneral ?? "") : undefined,
          captureSessionId: capturaId ?? undefined,
          plaudFileId: plaudFileId ?? undefined,
        }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string; aviso?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo guardar el borrador.");

      router.push(`/meetings/${meetingId}/minutes`);
      router.refresh();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo guardar el borrador.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Preparación del acta</CardTitle>
        <CardDescription>
          Elija de dónde sale el acta, revise lo que entra en el documento y guarde el borrador. La
          revisión y la aprobación son pasos aparte.
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-6">
        {yaHayActa ? (
          <Alert tone="info" title="Esta reunión ya tiene un acta">
            Si guarda aquí, se le llevará al acta existente para editarla en lugar de crear una
            segunda versión.
          </Alert>
        ) : null}

        {error ? (
          <Alert tone="danger" title="No se pudo completar la operación">
            {error}
          </Alert>
        ) : null}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">Origen del acta</legend>
          <p className="text-xs text-ink-muted">
            Queda registrado en el expediente y se declara en el PDF. Un acta redactada a mano no se
            presenta como generada por IA, ni al contrario.
          </p>

          <label className="flex items-start gap-3 rounded-card border border-line px-4 py-3">
            <input
              type="radio"
              name="origen"
              className="mt-1"
              checked={origen === "resumen_plaud"}
              disabled={!resumen}
              onChange={() => setOrigen("resumen_plaud")}
            />
            <span>
              <span className="text-sm font-medium text-ink">Desde el resumen de PLAUD</span>
              <span className="block text-xs text-ink-muted">
                {resumen
                  ? "No consume crédito de ningún proveedor: el resumen ya está hecho en el dispositivo."
                  : "No disponible: esta reunión no tiene resumen de PLAUD importado."}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-card border border-line px-4 py-3">
            <input
              type="radio"
              name="origen"
              className="mt-1"
              checked={origen === "redaccion_humana"}
              onChange={() => setOrigen("redaccion_humana")}
            />
            <span>
              <span className="text-sm font-medium text-ink">Redacción propia</span>
              <span className="block text-xs text-ink-muted">
                Usted escribe el acta. Queda registrado que la redactó una persona.
              </span>
            </span>
          </label>

          {iaDisponible ? (
            <p className="text-xs text-ink-muted">
              La generación con IA desde la transcripción sigue disponible en el apartado de abajo de
              esta página. <strong>Esa sí consume crédito</strong>, y en esta reunión partiría de una
              diarización que atribuyó 134 minutos a una sola voz.
            </p>
          ) : null}
        </fieldset>

        <Field label="Síntesis de la reunión" htmlFor="prep-sintesis">
          <Textarea
            id="prep-sintesis"
            rows={3}
            value={sintesis}
            onChange={(evento) => setSintesis(evento.target.value)}
            placeholder="Qué se trató y a qué se llegó, en pocas líneas."
          />
        </Field>

        <div className="space-y-3">
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-ink">
            <span>
              Temas tratados
              <span className="ml-2 text-xs font-normal text-ink-muted">
                {temas.length} tema(s)
                {resumen ? " · precargados desde el resumen de PLAUD" : ""}
              </span>
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setTemas((t) => [...t, { titulo: "", desarrollo: "" }])}
            >
              Añadir un tema
            </Button>
          </p>

          {temas.map((tema, indice) => (
            <div key={indice} className="space-y-2 rounded-card border border-line px-4 py-3">
              <Field label={`Tema ${indice + 1}`} htmlFor={`tema-${indice}`}>
                <Input
                  id={`tema-${indice}`}
                  value={tema.titulo}
                  onChange={(evento) =>
                    setTemas((t) =>
                      t.map((x, i) => (i === indice ? { ...x, titulo: evento.target.value } : x)),
                    )
                  }
                />
              </Field>
              <Field label="Desarrollo" htmlFor={`desarrollo-${indice}`}>
                <Textarea
                  id={`desarrollo-${indice}`}
                  rows={4}
                  value={tema.desarrollo}
                  onChange={(evento) =>
                    setTemas((t) =>
                      t.map((x, i) => (i === indice ? { ...x, desarrollo: evento.target.value } : x)),
                    )
                  }
                />
              </Field>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setTemas((t) => t.filter((_, i) => i !== indice))}
              >
                Quitar este tema
              </Button>
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-ink">
            <span>
              Acuerdos y compromisos
              <span className="ml-2 text-xs font-normal text-ink-muted">
                {acuerdos.length} · {sinAsignar} sin responsable nominal · {sinFecha} sin fecha
                confirmada
              </span>
            </span>
            <Button variant="secondary" size="sm" onClick={() => setAcuerdos((a) => [...a, { ...VACIO }])}>
              Añadir un compromiso
            </Button>
          </p>

          {sinAsignar > 0 || sinFecha > 0 ? (
            <Alert tone="review" title="Hay compromisos sin responsable o sin fecha">
              Se guardan así, marcados como pendientes. <strong>No se rellenan solos</strong>: «el
              equipo directivo» no es alguien a quien pedir cuentas, y «jueves» no es una fecha.
              Puede completarlos ahora o en la revisión del acta.
            </Alert>
          ) : null}

          {acuerdos.map((acuerdo, indice) => {
            const cambiar = (parche: Partial<Acuerdo>) =>
              setAcuerdos((a) => a.map((x, i) => (i === indice ? { ...x, ...parche } : x)));
            return (
              <div key={indice} className="space-y-3 rounded-card border border-line px-4 py-3">
                <Field label={`Compromiso ${indice + 1}`} htmlFor={`acuerdo-${indice}`}>
                  <Textarea
                    id={`acuerdo-${indice}`}
                    rows={2}
                    value={acuerdo.descripcion}
                    onChange={(evento) => cambiar({ descripcion: evento.target.value })}
                  />
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Field label="Responsable" htmlFor={`resp-${indice}`}>
                      <Input
                        id={`resp-${indice}`}
                        list="participantes-de-la-reunion"
                        value={acuerdo.responsable}
                        onChange={(evento) => cambiar({ responsable: evento.target.value })}
                        placeholder="Nombre de la persona"
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        checked={acuerdo.responsableAsignado}
                        onChange={(evento) => cambiar({ responsableAsignado: evento.target.checked })}
                      />
                      Es una persona concreta, no un colectivo
                    </label>
                    {!acuerdo.responsableAsignado ? (
                      <Badge tone="review">Pendiente de asignación</Badge>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <Field label="Fecha" htmlFor={`fecha-${indice}`}>
                      <Input
                        id={`fecha-${indice}`}
                        type="date"
                        value={acuerdo.fecha}
                        onChange={(evento) => cambiar({ fecha: evento.target.value })}
                      />
                    </Field>
                    <Field label="O lo que se dijo, tal cual" htmlFor={`fechatexto-${indice}`}>
                      <Input
                        id={`fechatexto-${indice}`}
                        value={acuerdo.fechaTexto}
                        onChange={(evento) => cambiar({ fechaTexto: evento.target.value })}
                        placeholder="jueves, durante la semana…"
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        checked={acuerdo.fechaConfirmada}
                        onChange={(evento) => cambiar({ fechaConfirmada: evento.target.checked })}
                      />
                      La fecha está confirmada
                    </label>
                    {!acuerdo.fechaConfirmada ? (
                      <Badge tone="review">Pendiente de confirmar</Badge>
                    ) : null}
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setAcuerdos((a) => a.filter((_, i) => i !== indice))}
                >
                  Quitar este compromiso
                </Button>
              </div>
            );
          })}

          <datalist id="participantes-de-la-reunion">
            {nombres.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>

        <Field
          label="Asuntos pendientes de confirmación"
          htmlFor="prep-pendientes"
          hint="Uno por línea. Lo que quedó sin resolver se dice, no se omite."
        >
          <Textarea
            id="prep-pendientes"
            rows={3}
            value={pendientes}
            onChange={(evento) => setPendientes(evento.target.value)}
            placeholder={"Disposiciones del 24 de diciembre.\nPresupuesto del evento."}
          />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void guardar()} disabled={enviando || !sintesis.trim()}>
            {enviando ? "Guardando…" : "Guardar el borrador y continuar al acta"}
          </Button>
          {!sintesis.trim() ? (
            <span className="text-xs text-ink-muted">La síntesis es obligatoria.</span>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}
