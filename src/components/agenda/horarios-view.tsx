"use client";

import React, { useState } from "react";
import type { Horario } from "@/lib/agenda/types";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";

export interface HorariosViewProps {
  horarios: Horario[];
  loading?: boolean;
  onRefresh?: () => void;
}

const DIAS = [
  { value: "lunes", label: "Lunes" },
  { value: "martes", label: "Martes" },
  { value: "miercoles", label: "Miércoles" },
  { value: "jueves", label: "Jueves" },
  { value: "viernes", label: "Viernes" },
];

export default function HorariosView({ horarios, loading = false, onRefresh }: HorariosViewProps) {
  const [filtroDocente, setFiltroDocente] = useState("");
  const [filtroCurso, setFiltroCurso] = useState("");
  const [filtroDia, setFiltroDia] = useState("");

  const horariosFiltrados = horarios.filter((h) => {
    if (filtroDocente && h.docente_codigo !== filtroDocente) return false;
    if (filtroCurso && !h.curso.toLowerCase().includes(filtroCurso.toLowerCase())) return false;
    if (filtroDia && h.dia.toLowerCase() !== filtroDia.toLowerCase()) return false;
    return true;
  });

  // Agrupar por curso + paralelo
  const grupos: Record<string, Horario[]> = {};
  horariosFiltrados.forEach((h) => {
    const key = `${h.curso} - ${h.paralelo}`;
    if (!grupos[key]) grupos[key] = [];
    grupos[key].push(h);
  });

  const codigosDocentes = [...new Set(horarios.map((h) => h.docente_codigo))].sort();

  const handleLimpiar = () => {
    setFiltroDocente("");
    setFiltroCurso("");
    setFiltroDia("");
  };

  return (
    <div className="space-y-6">
      {/* Barra de filtros */}
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:w-48">
            <Select
              value={filtroDocente}
              onChange={(e) => setFiltroDocente(e.target.value)}
              aria-label="Filtrar por docente"
            >
              <option value="">Todos los docentes</option>
              {codigosDocentes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-full sm:w-48">
            <Input
              type="text"
              placeholder="Buscar por curso..."
              value={filtroCurso}
              onChange={(e) => setFiltroCurso(e.target.value)}
              aria-label="Filtrar por curso"
            />
          </div>

          <div className="w-full sm:w-48">
            <Select
              value={filtroDia}
              onChange={(e) => setFiltroDia(e.target.value)}
              aria-label="Filtrar por día"
            >
              <option value="">Todos los días</option>
              {DIAS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Button onClick={handleLimpiar} variant="ghost" size="sm">
              Limpiar
            </Button>
            {onRefresh && (
              <Button onClick={onRefresh} disabled={loading} variant="secondary" size="sm">
                {loading ? "⟳ Actualizando..." : "↻ Actualizar"}
              </Button>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Contenido de Horarios */}
      {loading ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-ink-muted">
            <div className="inline-block size-6 animate-spin rounded-full border-2 border-brand-400 border-t-transparent mb-2" />
            <p>Cargando horarios de atención y clases...</p>
          </CardBody>
        </Card>
      ) : Object.keys(grupos).length === 0 ? (
        <Card>
          <CardBody className="py-12 text-center text-sm text-ink-muted">
            No se encontraron horarios que coincidan con los filtros seleccionados.
          </CardBody>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {Object.entries(grupos)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([grupoKey, items]) => (
              <Card key={grupoKey}>
                <CardHeader>
                  <CardTitle>{grupoKey}</CardTitle>
                  <CardDescription>
                    {items.length} {items.length === 1 ? "bloque horario" : "bloques horarios"}
                  </CardDescription>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-line bg-surface-inset/70 text-xs font-semibold uppercase tracking-wider text-ink-subtle">
                      <tr>
                        <th scope="col" className="px-4 py-3">Día</th>
                        <th scope="col" className="px-4 py-3">Horario</th>
                        <th scope="col" className="px-4 py-3">Materia</th>
                        <th scope="col" className="px-4 py-3">Docente</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {items.map((h) => (
                        <tr key={h.id} className="transition-colors hover:bg-surface-raised/40">
                          <td className="whitespace-nowrap px-4 py-3 font-medium capitalize text-ink">
                            {h.dia}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs font-mono text-brand-300">
                            {h.hora_inicio} - {h.hora_fin}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                            {h.materia}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-subtle">
                            {h.docente_nombre || h.docente_codigo}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
        </div>
      )}
    </div>
  );
}
