"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatClock } from "@/lib/utils";
import type { ResumenPlaud } from "@/lib/plaud/resumen";

interface Bloque {
  ordinal: number;
  start_seconds: number;
  end_seconds: number;
  title: string;
}

/**
 * Apartado B de «Hablantes»: el resumen que PLAUD elaboró de la grabación.
 *
 * ## Qué se muestra y qué no
 *
 * Se muestra lo que PLAUD escribió, tal como lo escribió, separado en sus
 * secciones y con sus tareas. **No se reinterpreta nada**: si el resumen dice
 * «pendiente de revisión interna», eso no se convierte en una decisión tomada,
 * y si atribuye una tarea a «@dirección», eso no se convierte en una persona.
 *
 * ## Por qué el contenido llega ya filtrado por el servidor
 *
 * Porque el resumen de una reunión directiva puede contener —y en la que
 * motivó esta pantalla contiene— diagnósticos médicos de menores con nombre y
 * apellido. El texto vive fuera del alcance de la API de datos y solo lo
 * entrega una función que comprueba que quien pregunta es el docente
 * responsable y **deja constancia de la consulta**.
 *
 * De ahí el aviso de la cabecera: quien lee esto está leyendo información
 * confidencial y su acceso queda registrado. Decirlo es parte de tratarla bien.
 */
export function PlaudSummaryPanel({
  resumen,
  bloques,
  confidencial,
}: {
  /** Nulo cuando PLAUD todavía no generó el resumen, que no es un resumen vacío. */
  resumen: ResumenPlaud | null;
  bloques: Bloque[];
  /**
   * Si el contenido se considera confidencial.
   *
   * Hoy es siempre cierto para el resumen de una reunión institucional: no se
   * puede saber de antemano si menciona datos de salud, y presumir que no los
   * menciona sería la presunción equivocada.
   */
  confidencial: boolean;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);

  if (!resumen) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Resumen de PLAUD</CardTitle>
        </CardHeader>
        <CardBody>
          <Alert tone="review" title="Todavía no hay resumen importado">
            <p>
              PLAUD elabora el resumen en su propia aplicación. Cuando esté disponible, impórtelo
              con el agente desde el equipo donde tiene iniciada la sesión del CLI:
            </p>
            <code className="mt-2 block rounded bg-white/60 px-2 py-1 font-mono text-xs">
              node scripts/plaud-cloud-agent.mjs --importar-resumen --archivo f_… --reunion … --captura …
            </code>
          </Alert>
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Resumen de PLAUD</CardTitle>
        <CardDescription>
          {resumen.secciones.length} secciones temáticas y {resumen.tareas.length} grupos de tareas,
          elaborados por el dispositivo a partir de la grabación.
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-5">
        {confidencial ? (
          <Alert tone="review" title="Contenido confidencial · su consulta queda registrada">
            <p>
              Este resumen puede contener información personal y de salud de estudiantes y sus
              familias. No está accesible para el resto de los perfiles del centro, y{" "}
              <strong>cada consulta se anota en el historial de auditoría</strong>. No lo copie a
              documentos de circulación general: el acta institucional usa una descripción no
              sensible y los detalles quedan en el expediente restringido.
            </p>
          </Alert>
        ) : null}

        {resumen.resumenGeneral ? (
          <div>
            <p className="text-sm font-medium text-ink">Resumen general</p>
            <p className="mt-1 text-sm text-ink">{resumen.resumenGeneral}</p>
          </div>
        ) : null}

        {bloques.length > 0 ? (
          <div>
            <p className="text-sm font-medium text-ink">
              Bloques temáticos
              <span className="ml-2 text-xs font-normal text-ink-muted">
                {bloques.length} bloques con sus marcas de tiempo
              </span>
            </p>
            <ul className="mt-2 divide-y divide-line rounded-card border border-line">
              {bloques.map((b) => (
                <li key={b.ordinal} className="flex items-baseline gap-3 px-4 py-2">
                  <span className="shrink-0 font-mono text-xs text-ink-muted">
                    {formatClock(Math.round(b.start_seconds))} –{" "}
                    {formatClock(Math.round(b.end_seconds))}
                  </span>
                  <span className="text-sm text-ink">{b.title}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div>
          <p className="text-sm font-medium text-ink">Secciones del resumen</p>
          <ul className="mt-2 space-y-2">
            {resumen.secciones.map((seccion) => {
              const desplegada = abierta === seccion.titulo;
              return (
                <li key={seccion.titulo} className="rounded-card border border-line">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                    onClick={() => setAbierta(desplegada ? null : seccion.titulo)}
                    aria-expanded={desplegada}
                  >
                    <span className="text-sm font-medium text-ink">{seccion.titulo}</span>
                    <span className="shrink-0 text-xs text-ink-muted">
                      {seccion.puntos.length > 0 ? `${seccion.puntos.length} puntos` : "detalle"}
                      {desplegada ? " ▾" : " ▸"}
                    </span>
                  </button>
                  {desplegada ? (
                    <div className="space-y-2 border-t border-line px-4 py-3">
                      {seccion.parrafos.map((parrafo, indice) => (
                        <p key={indice} className="text-sm text-ink">
                          {parrafo}
                        </p>
                      ))}
                      {seccion.puntos.length > 0 ? (
                        <ul className="list-disc space-y-1 pl-5">
                          {seccion.puntos.map((punto, indice) => (
                            <li key={indice} className="text-sm text-ink">
                              {punto}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <p className="text-sm font-medium text-ink">
            Tareas y responsables mencionados
            <span className="ml-2 text-xs font-normal text-ink-muted">
              tal como aparecen en el resumen
            </span>
          </p>
          {/*
            El punto de este apartado: los responsables que PLAUD menciona casi
            nunca son personas. Se enseñan como lo que son, y se dice que falta
            la asignación nominal, en lugar de resolverlo por cuenta propia.
          */}
          <Alert tone="info" title="Los responsables aquí son colectivos" className="mt-2">
            El resumen menciona «dirección», «equipo directivo» o un área, no a una persona
            concreta. <strong>A un colectivo no se le puede pedir cuentas</strong>, así que en la
            preparación del acta tendrá que asignar un nombre, o dejar el compromiso marcado como
            pendiente de asignación.
          </Alert>
          <ul className="mt-2 space-y-2">
            {resumen.tareas.map((tarea) => (
              <li key={tarea.responsableMencionado} className="rounded-card border border-line px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                  {tarea.responsableMencionado}
                  <Badge tone="review">Pendiente de asignación nominal</Badge>
                </p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {tarea.acciones.map((accion, indice) => (
                    <li key={indice} className="text-sm text-ink">
                      {accion}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </CardBody>
    </Card>
  );
}
