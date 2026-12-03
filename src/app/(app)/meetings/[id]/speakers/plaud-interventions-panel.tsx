"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { formatClock } from "@/lib/utils";

interface Intervencion {
  ordinal: number;
  start_seconds: number;
  end_seconds: number;
  speaker_label: string;
  text: string;
  total: number;
}

interface Voz {
  speaker_label: string;
  intervenciones: number;
  primeros_segundos: number;
}

interface Participante {
  id: string;
  display_name: string;
  position_title: string | null;
  required_signer: boolean;
}

/** Lo que la persona ya confirmó: voz → participante, o sin identificar. */
interface Correspondencia {
  speaker_label: string;
  participant_id: string | null;
}

const PAGINA = 50;
/** Valor del desplegable que significa «no identificado», distinto de vacío. */
const SIN_IDENTIFICAR = "__sin_identificar__";

/**
 * Apartado A de «Hablantes»: las intervenciones de PLAUD y quién es cada voz.
 *
 * ## Qué problema resuelve
 *
 * Deepgram devolvió cinco intervenciones y dos voces para una reunión de 134
 * minutos con nueve personas, con una sola voz acumulando toda la reunión.
 * Asignar hablantes con eso era imposible.
 *
 * PLAUD, sobre el mismo audio, distinguió **diez voces en 1396
 * intervenciones**. Esta pantalla las muestra y deja que la persona empareje
 * cada voz con un participante.
 *
 * ## La decisión que esta pantalla **no** toma
 *
 * Diez voces y nueve participantes registrados. La diferencia no se reparte
 * para que cuadre: pudo entrar alguien no convocado, o el aparato pudo partir
 * la voz de una misma persona en dos. Por eso cada voz se asigna de una en una,
 * **«Hablante no identificado» es una opción explícita**, y la pantalla avisa
 * del desajuste en lugar de resolverlo sola.
 *
 * Tampoco presupone nada por estar alguien en la lista de participantes: una
 * voz sin asignar se queda sin asignar.
 */
export function PlaudInterventionsPanel({
  meetingId,
  voces,
  participantes,
  correspondenciasIniciales,
  audioUrl,
}: {
  meetingId: string;
  voces: Voz[];
  participantes: Participante[];
  correspondenciasIniciales: Correspondencia[];
  /**
   * Enlace temporal al audio, si está disponible.
   *
   * Permite escuchar el fragmento de una intervención para comprobar de quién
   * es la voz antes de asignarla. Sin él la asignación sería a ciegas, así que
   * cuando falta la pantalla lo dice en lugar de ofrecer un botón muerto.
   */
  audioUrl: string | null;
}) {
  const [intervenciones, setIntervenciones] = useState<Intervencion[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [buscar, setBuscar] = useState("");
  const [filtroVoz, setFiltroVoz] = useState<string>("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [mapa, setMapa] = useState<Map<string, string | null>>(
    () => new Map(correspondenciasIniciales.map((c) => [c.speaker_label, c.participant_id])),
  );

  const audio = useRef<HTMLAudioElement | null>(null);
  const montado = useRef(true);

  const consultar = useCallback(
    async (opciones: { pagina: number; buscar: string; voz: string }) => {
      setCargando(true);
      try {
        const parametros = new URLSearchParams({
          meetingId,
          limite: String(PAGINA),
          desplazamiento: String(opciones.pagina * PAGINA),
        });
        if (opciones.buscar.trim()) parametros.set("buscar", opciones.buscar.trim());
        if (opciones.voz) parametros.set("interlocutor", opciones.voz);

        const respuesta = await fetch("/api/plaud/notes/segments?" + parametros.toString(), {
          cache: "no-store",
        });
        if (!respuesta.ok) {
          const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
          throw new Error(cuerpo.error ?? "No se pudieron leer las intervenciones.");
        }
        const datos = (await respuesta.json()) as { intervenciones: Intervencion[]; total: number };
        if (!montado.current) return;
        setError(null);
        setIntervenciones(datos.intervenciones);
        setTotal(datos.total);
      } catch (fallo) {
        if (!montado.current) return;
        setError(fallo instanceof Error ? fallo.message : "No se pudieron leer las intervenciones.");
      } finally {
        if (montado.current) setCargando(false);
      }
    },
    [meetingId],
  );

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // La búsqueda espera a que la persona deje de teclear: 1396 intervenciones no
  // se consultan en cada pulsación.
  useEffect(() => {
    const temporizador = window.setTimeout(() => {
      setPagina(0);
      void consultar({ pagina: 0, buscar, voz: filtroVoz });
    }, 350);
    return () => window.clearTimeout(temporizador);
  }, [buscar, filtroVoz, consultar]);

  const irA = (siguiente: number) => {
    setPagina(siguiente);
    void consultar({ pagina: siguiente, buscar, voz: filtroVoz });
  };

  async function asignar(speakerLabel: string, valor: string) {
    const participantId = valor === SIN_IDENTIFICAR ? null : valor;
    setGuardando(speakerLabel);
    setError(null);
    setAviso(null);
    try {
      const respuesta = await fetch("/api/plaud/notes/speakers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ meetingId, speakerLabel, participantId }),
      });
      const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se pudo guardar la correspondencia.");
      setMapa((previo) => new Map(previo).set(speakerLabel, participantId));
      setAviso(
        participantId
          ? `${speakerLabel} queda asignado. Puede corregirlo cuando quiera.`
          : `${speakerLabel} queda como hablante no identificado.`,
      );
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo guardar la correspondencia.");
    } finally {
      setGuardando(null);
    }
  }

  function escuchar(desde: number) {
    if (!audioUrl || !audio.current) return;
    audio.current.currentTime = desde;
    void audio.current.play();
  }

  const nombrePor = useMemo(
    () => new Map(participantes.map((p) => [p.id, p.display_name])),
    [participantes],
  );

  const asignadas = [...mapa.values()].filter((v) => v !== null).length;
  const sinIdentificar = [...mapa.values()].filter((v) => v === null).length;
  const pendientes = voces.length - mapa.size;
  const paginas = Math.max(1, Math.ceil(total / PAGINA));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Intervenciones y hablantes</CardTitle>
        <CardDescription>
          {voces.length} voces diferenciadas por el dispositivo en {total > 0 ? total : "—"}{" "}
          intervenciones. Empareje cada voz con una persona, o déjela sin identificar.
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-5">
        {/*
          El desajuste se dice, no se resuelve. Diez voces y nueve participantes
          puede significar que entró alguien o que el aparato partió una voz en
          dos, y repartirlas para que cuadre atribuiría frases a quien no las
          dijo.
        */}
        {voces.length !== participantes.length ? (
          <Alert
            tone="review"
            title={
              voces.length > participantes.length
                ? "Hay más voces que personas registradas"
                : "Hay menos voces que personas registradas"
            }
          >
            <p>
              El dispositivo distinguió <strong>{voces.length} voces</strong> y en la reunión constan{" "}
              <strong>{participantes.length} participantes</strong>.{" "}
              {/*
                El desajuste se explica según su dirección. Decir «más voces»
                cuando hay menos afirma lo contrario de lo que se ve en
                pantalla, y eso desorienta justo en el paso donde hay que
                decidir con cuidado.
              */}
              {voces.length > participantes.length
                ? "Puede que interviniera alguien no convocado, o que el aparato separara en dos la voz de una misma persona."
                : "Puede que alguien no interviniera, o que el aparato juntara en una sola voz a dos personas con timbre parecido."}{" "}
              <strong>No se reparten solas</strong>: compruebe escuchando y deje sin identificar lo
              que no pueda confirmar.
            </p>
          </Alert>
        ) : null}

        {error ? (
          <Alert tone="danger" title="No se pudo completar la operación">
            {error}
          </Alert>
        ) : null}
        {aviso ? <Alert tone="verified" title="Guardado">{aviso}</Alert> : null}

        <div className="space-y-3">
          <p className="text-sm font-medium text-ink">
            Correspondencia de voces
            <span className="ml-2 text-xs font-normal text-ink-muted">
              {asignadas} asignadas · {sinIdentificar} sin identificar · {pendientes} por revisar
            </span>
          </p>

          <ul className="divide-y divide-line rounded-card border border-line">
            {voces.map((voz) => {
              const elegido = mapa.has(voz.speaker_label)
                ? (mapa.get(voz.speaker_label) ?? SIN_IDENTIFICAR)
                : "";
              const nombre = mapa.get(voz.speaker_label);
              return (
                <li
                  key={voz.speaker_label}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{voz.speaker_label}</p>
                    <p className="text-xs text-ink-muted">
                      {voz.intervenciones} intervenciones · primera a los{" "}
                      {formatClock(Math.round(voz.primeros_segundos))}
                      {audioUrl ? (
                        <>
                          {" · "}
                          <button
                            type="button"
                            className="underline"
                            onClick={() => escuchar(voz.primeros_segundos)}
                          >
                            escuchar
                          </button>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <span className="flex shrink-0 items-center gap-2">
                    {mapa.has(voz.speaker_label) ? (
                      <Badge tone={nombre ? "verified" : "neutral"}>
                        {nombre ? (nombrePor.get(nombre) ?? "Asignada") : "No identificado"}
                      </Badge>
                    ) : (
                      <Badge tone="review">Por revisar</Badge>
                    )}
                    <select
                      className="rounded-card border border-line px-2 py-1 text-sm"
                      value={elegido}
                      disabled={guardando === voz.speaker_label}
                      onChange={(evento) => void asignar(voz.speaker_label, evento.target.value)}
                      aria-label={`Persona que corresponde a ${voz.speaker_label}`}
                    >
                      <option value="" disabled>
                        Seleccione…
                      </option>
                      {/*
                        Primero, y por su nombre completo: no identificar una voz
                        es una respuesta legítima y tiene que ser fácil de dar.
                      */}
                      <option value={SIN_IDENTIFICAR}>Hablante no identificado</option>
                      {participantes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.display_name}
                          {p.position_title ? ` · ${p.position_title}` : ""}
                          {p.required_signer ? "" : " · no firmante"}
                        </option>
                      ))}
                    </select>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {audioUrl ? (
          <audio ref={audio} src={audioUrl} controls preload="none" className="w-full" />
        ) : (
          <Alert tone="info" title="El audio no está disponible en esta pantalla">
            Puede asignar las voces por el contenido de sus intervenciones, pero sin escuchar la
            grabación la comprobación es más débil. Deje sin identificar lo que no pueda confirmar.
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Field label="Buscar en las intervenciones" htmlFor="plaud-buscar">
            <Input
              id="plaud-buscar"
              value={buscar}
              onChange={(evento) => setBuscar(evento.target.value)}
              placeholder="Palabra o frase"
            />
          </Field>
          <Field label="Filtrar por voz" htmlFor="plaud-voz">
            <select
              id="plaud-voz"
              className="w-full rounded-card border border-line px-3 py-2 text-sm"
              value={filtroVoz}
              onChange={(evento) => setFiltroVoz(evento.target.value)}
            >
              <option value="">Todas las voces</option>
              {voces.map((v) => (
                <option key={v.speaker_label} value={v.speaker_label}>
                  {v.speaker_label} ({v.intervenciones})
                </option>
              ))}
            </select>
          </Field>
        </div>

        {cargando ? <p className="text-sm text-ink-muted">Consultando…</p> : null}

        {!cargando && intervenciones.length === 0 ? (
          <Alert tone="review" title="Ninguna intervención coincide">
            {buscar.trim() || filtroVoz
              ? "Pruebe con otra palabra o quite el filtro de voz."
              : "Esta reunión no tiene intervenciones de PLAUD importadas."}
          </Alert>
        ) : null}

        {intervenciones.length > 0 ? (
          <>
            <ul className="divide-y divide-line rounded-card border border-line">
              {intervenciones.map((i) => {
                const asignada = mapa.get(i.speaker_label);
                return (
                  <li key={i.ordinal} className="px-4 py-3">
                    <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-mono">
                        {formatClock(Math.round(i.start_seconds))} –{" "}
                        {formatClock(Math.round(i.end_seconds))}
                      </span>
                      <Badge tone={asignada ? "verified" : "neutral"}>
                        {/*
                          Si la voz no está asignada se dice así. Nunca se
                          rellena con el nombre de alguien «probable».
                        */}
                        {asignada
                          ? (nombrePor.get(asignada) ?? i.speaker_label)
                          : mapa.has(i.speaker_label)
                            ? "Hablante no identificado"
                            : i.speaker_label}
                      </Badge>
                      {audioUrl ? (
                        <button
                          type="button"
                          className="underline"
                          onClick={() => escuchar(i.start_seconds)}
                        >
                          escuchar
                        </button>
                      ) : null}
                    </p>
                    <p className="mt-1 text-sm text-ink">{i.text}</p>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-muted">
                {total} intervención(es) · página {pagina + 1} de {paginas}
              </p>
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagina === 0 || cargando}
                  onClick={() => irA(pagina - 1)}
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagina + 1 >= paginas || cargando}
                  onClick={() => irA(pagina + 1)}
                >
                  Siguiente
                </Button>
              </span>
            </div>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}
