"use client";

import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

type Apartado = "intervenciones" | "resumen" | "preparacion";

/**
 * Los tres apartados de «Hablantes», en pestañas.
 *
 * Están separados porque responden a tres preguntas distintas y en ese orden:
 * **quién habló** (las intervenciones de PLAUD y su correspondencia con las
 * personas), **qué se dijo** (el resumen que el dispositivo elaboró) y **qué
 * entra en el acta** (la preparación).
 *
 * En una sola página serían más de 1400 intervenciones, doce secciones y un
 * formulario compitiendo por la atención; y la primera consecuencia sería que
 * nadie revisaría la correspondencia de voces, que es justo el paso que evita
 * atribuir frases a quien no las dijo.
 */
export function PlaudTabs({
  intervenciones,
  resumen,
  preparacion,
  avisoDeVoces,
}: {
  intervenciones: ReactNode;
  resumen: ReactNode;
  preparacion: ReactNode;
  /** Cuántas voces quedan por revisar, para señalarlo en la pestaña. */
  avisoDeVoces: number;
}) {
  const [actual, setActual] = useState<Apartado>("intervenciones");

  const pestanas: { clave: Apartado; etiqueta: string; aviso?: number }[] = [
    { clave: "intervenciones", etiqueta: "A · Intervenciones y hablantes", aviso: avisoDeVoces },
    { clave: "resumen", etiqueta: "B · Resumen de PLAUD" },
    { clave: "preparacion", etiqueta: "C · Preparación del acta" },
  ];

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-2" aria-label="Apartados de hablantes">
        {pestanas.map((p) => (
          <button
            key={p.clave}
            type="button"
            onClick={() => setActual(p.clave)}
            aria-current={actual === p.clave ? "page" : undefined}
            className={cn(
              "rounded-card border px-3 py-2 text-sm",
              actual === p.clave
                ? "border-ink bg-ink text-white"
                : "border-line bg-white text-ink hover:bg-surface",
            )}
          >
            {p.etiqueta}
            {p.aviso && p.aviso > 0 ? (
              <span className="ml-2 rounded-full bg-review-100 px-2 py-0.5 text-xs text-review-700">
                {p.aviso} por revisar
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      {/*
        Solo se monta el apartado visible. El de intervenciones consulta al
        servidor en cuanto se monta, y el del resumen deja constancia de la
        consulta en la auditoría: cargar los tres de golpe registraría accesos
        a información confidencial que nadie pidió ver.
      */}
      {actual === "intervenciones" ? intervenciones : null}
      {actual === "resumen" ? resumen : null}
      {actual === "preparacion" ? preparacion : null}
    </div>
  );
}
