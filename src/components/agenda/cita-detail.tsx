"use client";

import React, { useState } from "react";
import type { Cita, SeguimientoPayload } from "@/lib/agenda/types";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/field";

export interface CitaDetailProps {
  cita: Cita;
  onEdit: () => void;
  onCancel: () => void;
  onSeguimiento: (id: string | number, payload: SeguimientoPayload) => void;
  onBack: () => void;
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

function getSeguimientoTone(estado?: string): BadgeTone {
  switch (estado) {
    case "asistio":
      return "verified";
    case "no_asistio":
      return "danger";
    case "reagendar":
      return "review";
    default:
      return "neutral";
  }
}

export default function CitaDetail({ cita, onEdit, onCancel, onSeguimiento, onBack }: CitaDetailProps) {
  const [showSeguimiento, setShowSeguimiento] = useState(false);
  const [segEstado, setSegEstado] = useState(cita.estado_seguimiento || "pendiente");
  const [segNotas, setSegNotas] = useState(cita.notas_seguimiento || "");

  const handleSubmitSeguimiento = (e: React.FormEvent) => {
    e.preventDefault();
    onSeguimiento(cita.id, {
      estado_seguimiento: segEstado,
      notas_seguimiento: segNotas,
    });
    setShowSeguimiento(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <Button onClick={onBack} variant="secondary" size="sm">
          ← Volver al listado
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CardTitle>Cita #{cita.id}</CardTitle>
            <Badge tone={getEstadoTone(cita.estado)}>{cita.estado || "pendiente"}</Badge>
          </div>
          {cita.estado_seguimiento && (
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <span>Seguimiento:</span>
              <Badge tone={getSeguimientoTone(cita.estado_seguimiento)}>{cita.estado_seguimiento}</Badge>
            </div>
          )}
        </CardHeader>

        <CardBody className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Estudiante</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.estudiante}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Representante</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.representante}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Teléfono</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.telefono}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3 sm:col-span-2 lg:col-span-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Motivo</span>
              <span className="mt-1 block text-sm leading-relaxed text-ink">{cita.motivo}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Fecha</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.fecha}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Hora</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.hora}</span>
            </div>

            <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Duración</span>
              <span className="mt-1 block text-sm font-medium text-ink">{cita.duracion_min} min</span>
            </div>

            {cita.notas_seguimiento ? (
              <div className="rounded-xl border border-line bg-surface-inset/60 p-3 sm:col-span-2 lg:col-span-3">
                <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Notas de seguimiento</span>
                <span className="mt-1 block text-sm leading-relaxed text-ink">{cita.notas_seguimiento}</span>
              </div>
            ) : null}

            {cita.created_at && (
              <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
                <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Creada</span>
                <span className="mt-1 block text-xs text-ink-muted">{cita.created_at}</span>
              </div>
            )}

            {cita.updated_at && (
              <div className="rounded-xl border border-line bg-surface-inset/60 p-3">
                <span className="block text-xs font-semibold uppercase tracking-wider text-ink-subtle">Actualizada</span>
                <span className="mt-1 block text-xs text-ink-muted">{cita.updated_at}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            {cita.estado !== "cancelada" && (
              <>
                <Button onClick={onEdit} variant="primary" size="sm">
                  ✏ Editar
                </Button>
                <Button onClick={() => setShowSeguimiento(!showSeguimiento)} variant="secondary" size="sm">
                  📝 {showSeguimiento ? "Ocultar seguimiento" : "Seguimiento"}
                </Button>
                <Button onClick={onCancel} variant="danger" size="sm">
                  ✕ Cancelar Cita
                </Button>
              </>
            )}
          </div>

          {showSeguimiento && (
            <form onSubmit={handleSubmitSeguimiento} className="rounded-xl border border-line-strong bg-surface-inset/90 p-4 space-y-4">
              <h4 className="text-sm font-semibold text-ink">Registrar Seguimiento</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Estado de seguimiento" htmlFor="seg-estado">
                  <Select
                    id="seg-estado"
                    value={segEstado}
                    onChange={(e) => setSegEstado(e.target.value)}
                  >
                    <option value="pendiente">Pendiente</option>
                    <option value="asistio">Asistió</option>
                    <option value="no_asistio">No asistió</option>
                    <option value="reagendar">Reagendar</option>
                  </Select>
                </Field>
              </div>
              <Field label="Notas" htmlFor="seg-notas">
                <Textarea
                  id="seg-notas"
                  value={segNotas}
                  onChange={(e) => setSegNotas(e.target.value)}
                  rows={4}
                  placeholder="Notas del seguimiento post-cita..."
                />
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" onClick={() => setShowSeguimiento(false)} variant="ghost" size="sm">
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Guardar Seguimiento
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
