"use client";

import React, { useState, useEffect } from "react";
import { api } from "@/lib/agenda/client";
import type { Cita, CitaFormData, DisponibilidadSlot } from "@/lib/agenda/types";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";

export interface CitaFormProps {
  cita?: Cita | null;
  editing?: boolean;
  onSave: (data: CitaFormData) => void;
  onCancel: () => void;
}

const DEFAULT_HOURS = [
  "08:00", "08:30", "09:00", "09:30", "10:00", "10:30",
  "11:00", "11:30", "13:00", "13:30", "14:00", "14:30",
  "15:00", "15:30", "16:00", "16:30",
];

export default function CitaForm({ cita, editing = false, onSave, onCancel }: CitaFormProps) {
  const [formData, setFormData] = useState<CitaFormData>(() => ({
    estudiante: (editing && cita?.estudiante) || "",
    representante: (editing && cita?.representante) || "",
    telefono: (editing && cita?.telefono) || "",
    motivo: (editing && cita?.motivo) || "",
    fecha: (editing && cita?.fecha) || "",
    hora: (editing && cita?.hora) || "",
    duracion_min: (editing && cita?.duracion_min) || 30,
  }));
  const [slots, setSlots] = useState<DisponibilidadSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let ignore = false;
    const fecha = formData.fecha;
    if (!fecha) {
      return;
    }

    async function fetchDisponibilidad() {
      setLoadingSlots(true);
      try {
        const data = await api.getDisponibilidad(fecha);
        if (!ignore) {
          setSlots(data.slots || []);
        }
      } catch {
        if (!ignore) {
          setSlots([]);
        }
      } finally {
        if (!ignore) {
          setLoadingSlots(false);
        }
      }
    }

    fetchDisponibilidad();
    return () => {
      ignore = true;
    };
  }, [formData.fecha]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === "duracion_min" ? Number(value) : value,
    }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!formData.estudiante.trim()) newErrors.estudiante = "Requerido";
    if (!formData.representante.trim()) newErrors.representante = "Requerido";
    if (!formData.telefono.trim()) newErrors.telefono = "Requerido";
    if (!formData.motivo.trim()) newErrors.motivo = "Requerido";
    if (!formData.fecha) newErrors.fecha = "Requerido";
    if (!formData.hora) newErrors.hora = "Requerido";

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    onSave(formData);
  };

  const slotsDisponibles = slots.filter((s) => s.disponible);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{editing ? "Editar Cita" : "Nueva Cita"}</CardTitle>
      </CardHeader>

      <CardBody>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Estudiante *" htmlFor="estudiante" error={errors.estudiante}>
              <Input
                id="estudiante"
                type="text"
                name="estudiante"
                value={formData.estudiante}
                onChange={handleChange}
                placeholder="Nombre completo del estudiante"
              />
            </Field>

            <Field label="Representante *" htmlFor="representante" error={errors.representante}>
              <Input
                id="representante"
                type="text"
                name="representante"
                value={formData.representante}
                onChange={handleChange}
                placeholder="Nombre del padre, madre o tutor"
              />
            </Field>

            <Field label="Teléfono *" htmlFor="telefono" error={errors.telefono}>
              <Input
                id="telefono"
                type="tel"
                name="telefono"
                value={formData.telefono}
                onChange={handleChange}
                placeholder="0999999999"
              />
            </Field>

            <Field label="Motivo *" htmlFor="motivo" error={errors.motivo}>
              <Input
                id="motivo"
                type="text"
                name="motivo"
                value={formData.motivo}
                onChange={handleChange}
                placeholder="Motivo de la cita"
              />
            </Field>

            <Field label="Fecha *" htmlFor="fecha" error={errors.fecha}>
              <Input
                id="fecha"
                type="date"
                name="fecha"
                value={formData.fecha}
                onChange={handleChange}
              />
            </Field>

            <Field
              label="Hora *"
              htmlFor="hora"
              error={errors.hora}
              hint={
                loadingSlots
                  ? "Cargando disponibilidad..."
                  : slotsDisponibles.length > 0
                  ? `${slotsDisponibles.length} slots disponibles`
                  : undefined
              }
            >
              <Select
                id="hora"
                name="hora"
                value={formData.hora}
                onChange={handleChange}
              >
                <option value="">Seleccionar hora...</option>
                {slots.length > 0
                  ? slots.map((s) => (
                      <option key={s.hora} value={s.hora} disabled={!s.disponible}>
                        {s.hora} {s.disponible ? "" : "(ocupado)"}
                      </option>
                    ))
                  : DEFAULT_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
              </Select>
            </Field>

            <Field label="Duración (minutos)" htmlFor="duracion_min">
              <Select
                id="duracion_min"
                name="duracion_min"
                value={formData.duracion_min}
                onChange={handleChange}
              >
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
            <Button type="button" onClick={onCancel} variant="secondary">
              Cancelar
            </Button>
            <Button type="submit" variant="primary">
              {editing ? "Actualizar" : "Crear"} Cita
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
