"use client";

import React from "react";
import type { Cita } from "@/lib/agenda/types";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export interface DashboardProps {
  citas: Cita[];
  loading?: boolean;
  onRefresh?: () => void;
}

function getEstadoTone(estado?: string): BadgeTone {
  switch (estado) {
    case "confirmada":
      return "info";
    case "completada":
      return "verified";
    case "cancelada":
      return "danger";
    case "pendiente":
    default:
      return "review";
  }
}

export default function Dashboard({ citas, loading = false, onRefresh }: DashboardProps) {
  const hoy = new Date().toISOString().slice(0, 10);

  const citasHoy = citas.filter((c) => c.fecha === hoy && c.estado !== "cancelada");
  const proximas = citas
    .filter((c) => c.fecha > hoy && c.estado === "confirmada")
    .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
  const canceladas = citas.filter((c) => c.estado === "cancelada");
  const completadas = citas.filter((c) => c.estado === "completada");
  const pendientesSeguimiento = citas.filter(
    (c) =>
      c.estado_seguimiento === "pendiente" ||
      (c.estado === "confirmada" && c.fecha < hoy && !c.estado_seguimiento)
  );

  const stats = [
    { label: "Citas Hoy", value: citasHoy.length, tone: "text-brand-300 border-brand-500/30 bg-brand-soft/40" },
    { label: "Próximas", value: proximas.length, tone: "text-verified-400 border-verified-500/30 bg-verified-soft/40" },
    { label: "Canceladas", value: canceladas.length, tone: "text-danger-400 border-danger-500/30 bg-danger-soft/40" },
    { label: "Completadas", value: completadas.length, tone: "text-azure-300 border-azure-400/30 bg-surface-raised/40" },
    { label: "Seguimiento Pendiente", value: pendientesSeguimiento.length, tone: "text-review-400 border-review-500/30 bg-review-soft/40" },
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado del Dashboard */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Dashboard de Agenda</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Resumen en tiempo real del estado de atenciones y citas institucionales.
          </p>
        </div>
        {onRefresh && (
          <Button onClick={onRefresh} disabled={loading} variant="secondary" size="sm">
            {loading ? "⟳ Actualizando..." : "↻ Actualizar"}
          </Button>
        )}
      </div>

      {/* Tarjetas de estadísticas */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s, i) => (
          <div
            key={i}
            className={`rounded-card border p-4 transition-transform hover:-translate-y-0.5 ${s.tone}`}
          >
            <div className="text-2xl font-bold text-ink">{s.value}</div>
            <div className="mt-1 text-xs font-medium text-ink-muted">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Secciones de Citas */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Citas de Hoy */}
        <Card>
          <CardHeader>
            <CardTitle>📅 Citas de Hoy ({citasHoy.length})</CardTitle>
            <CardDescription>Atenciones programadas para el día de hoy.</CardDescription>
          </CardHeader>
          {citasHoy.length === 0 ? (
            <CardBody className="py-8 text-center text-sm text-ink-muted">
              No hay citas programadas para hoy.
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-surface-inset/70 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  <tr>
                    <th scope="col" className="px-4 py-3">Hora</th>
                    <th scope="col" className="px-4 py-3">Estudiante</th>
                    <th scope="col" className="px-4 py-3">Representante</th>
                    <th scope="col" className="px-4 py-3">Motivo</th>
                    <th scope="col" className="px-4 py-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {citasHoy.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-surface-raised/40">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-brand-300">
                        {c.hora}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                        {c.estudiante}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                        {c.representante}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-ink-subtle">
                        {c.motivo}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Badge tone={getEstadoTone(c.estado)}>{c.estado || "pendiente"}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Próximas Citas */}
        <Card>
          <CardHeader>
            <CardTitle>📌 Próximas Citas ({proximas.length})</CardTitle>
            <CardDescription>Citas confirmadas para los próximos días.</CardDescription>
          </CardHeader>
          {proximas.length === 0 ? (
            <CardBody className="py-8 text-center text-sm text-ink-muted">
              No hay próximas citas confirmadas.
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-surface-inset/70 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                  <tr>
                    <th scope="col" className="px-4 py-3">Fecha</th>
                    <th scope="col" className="px-4 py-3">Hora</th>
                    <th scope="col" className="px-4 py-3">Estudiante</th>
                    <th scope="col" className="px-4 py-3">Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {proximas.slice(0, 10).map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-surface-raised/40">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-ink">
                        {c.fecha}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-brand-300">
                        {c.hora}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                        {c.estudiante}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-ink-subtle">
                        {c.motivo}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
