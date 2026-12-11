"use client";

import React from "react";
import type { Docente } from "@/lib/agenda/types";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export interface DocentesListProps {
  docentes: Docente[];
  loading?: boolean;
  onRefresh?: () => void;
}

export default function DocentesList({ docentes, loading = false, onRefresh }: DocentesListProps) {
  if (loading) {
    return (
      <Card>
        <CardBody className="py-12 text-center text-sm text-ink-muted">
          <div className="inline-block size-6 animate-spin rounded-full border-2 border-brand-400 border-t-transparent mb-2" />
          <p>Cargando nómina de docentes...</p>
        </CardBody>
      </Card>
    );
  }

  if (docentes.length === 0) {
    return (
      <Card>
        <CardBody className="py-12 text-center text-sm text-ink-muted">
          No hay docentes registrados o cargados en el sistema.
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Nómina de Docentes</CardTitle>
          <CardDescription>
            {docentes.length} {docentes.length === 1 ? "docente registrado" : "docentes registrados"} para atención y agenda.
          </CardDescription>
        </div>
        {onRefresh && (
          <Button onClick={onRefresh} disabled={loading} variant="secondary" size="sm">
            {loading ? "⟳" : "↻"} Actualizar
          </Button>
        )}
      </CardHeader>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-surface-inset/70 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
            <tr>
              <th scope="col" className="px-5 py-3.5">Código</th>
              <th scope="col" className="px-5 py-3.5">Nombre</th>
              <th scope="col" className="px-5 py-3.5">Materia Principal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {docentes.map((d) => (
              <tr key={d.codigo} className="transition-colors hover:bg-surface-raised/40">
                <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-brand-300">
                  {d.codigo}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 font-medium text-ink">
                  {d.nombre_ficticio}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 text-ink-muted">
                  {d.materia_principal}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
