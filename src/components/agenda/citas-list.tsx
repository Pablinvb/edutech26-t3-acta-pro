"use client";

import React, { useState } from "react";
import type { Cita } from "@/lib/agenda/types";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";

export interface CitasListProps {
  citas: Cita[];
  loading?: boolean;
  onSelect: (cita: Cita) => void;
  onEdit: (cita: Cita) => void;
  onCancel: (cita: Cita) => void;
  onRefresh: () => void;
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

export default function CitasList({
  citas,
  loading = false,
  onSelect,
  onEdit,
  onCancel,
  onRefresh,
}: CitasListProps) {
  const [filtroEstudiante, setFiltroEstudiante] = useState("");
  const [filtroFecha, setFiltroFecha] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");

  const citasFiltradas = citas.filter((c) => {
    if (filtroEstudiante && !c.estudiante.toLowerCase().includes(filtroEstudiante.toLowerCase())) {
      return false;
    }
    if (filtroFecha && c.fecha !== filtroFecha) {
      return false;
    }
    if (filtroEstado && c.estado !== filtroEstado) {
      return false;
    }
    return true;
  });

  const handleLimpiar = () => {
    setFiltroEstudiante("");
    setFiltroFecha("");
    setFiltroEstado("");
  };

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-56">
            <Input
              type="text"
              placeholder="Buscar por estudiante..."
              value={filtroEstudiante}
              onChange={(e) => setFiltroEstudiante(e.target.value)}
              aria-label="Filtrar por estudiante"
            />
          </div>
          <div className="w-full sm:w-44">
            <Input
              type="date"
              value={filtroFecha}
              onChange={(e) => setFiltroFecha(e.target.value)}
              aria-label="Filtrar por fecha"
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              value={filtroEstado}
              onChange={(e) => setFiltroEstado(e.target.value)}
              aria-label="Filtrar por estado"
            >
              <option value="">Todos los estados</option>
              <option value="pendiente">Pendiente</option>
              <option value="confirmada">Confirmada</option>
              <option value="completada">Completada</option>
              <option value="cancelada">Cancelada</option>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={handleLimpiar} variant="ghost" size="sm">
              Limpiar
            </Button>
            <Button onClick={onRefresh} disabled={loading} variant="secondary" size="sm">
              {loading ? "⟳ Actualizando..." : "↻ Actualizar"}
            </Button>
          </div>
        </CardBody>
      </Card>

      {/* Lista */}
      {loading ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-ink-muted">
            <div className="inline-block size-6 animate-spin rounded-full border-2 border-brand-400 border-t-transparent mb-2" />
            <p>Cargando citas agendadas...</p>
          </CardBody>
        </Card>
      ) : citasFiltradas.length === 0 ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-ink-muted">
            No se encontraron citas que coincidan con la búsqueda.
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-inset/70 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                <tr>
                  <th scope="col" className="px-5 py-3.5">#</th>
                  <th scope="col" className="px-5 py-3.5">Estudiante</th>
                  <th scope="col" className="px-5 py-3.5">Representante</th>
                  <th scope="col" className="px-5 py-3.5">Fecha y Hora</th>
                  <th scope="col" className="px-5 py-3.5">Duración</th>
                  <th scope="col" className="px-5 py-3.5">Estado</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {citasFiltradas.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-surface-raised/40">
                    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-brand-300">
                      #{c.id}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 font-medium text-ink">
                      {c.estudiante}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-ink-muted">
                      {c.representante}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs text-ink">
                      {c.fecha} · {c.hora}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-ink-muted">
                      {c.duracion_min} min
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <Badge tone={getEstadoTone(c.estado)}>{c.estado || "pendiente"}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button onClick={() => onSelect(c)} variant="secondary" size="sm">
                          Detalle
                        </Button>
                        {c.estado !== "cancelada" && (
                          <>
                            <Button onClick={() => onEdit(c)} variant="ghost" size="sm">
                              Editar
                            </Button>
                            <Button onClick={() => onCancel(c)} variant="danger" size="sm">
                              Cancelar
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
