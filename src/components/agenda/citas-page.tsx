"use client";

import React, { useState } from "react";
import type { Cita, CitaFormData, SeguimientoPayload } from "@/lib/agenda/types";
import { api } from "@/lib/agenda/client";
import CitasList from "./citas-list";
import CitaForm from "./cita-form";
import CitaDetail from "./cita-detail";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";

export interface CitasPageProps {
  citas: Cita[];
  loading?: boolean;
  onRefresh: () => void;
}

export default function CitasPage({ citas, loading = false, onRefresh }: CitasPageProps) {
  const [view, setView] = useState<"list" | "form" | "detail">("list");
  const [selectedCita, setSelectedCita] = useState<Cita | null>(null);
  const [editing, setEditing] = useState(false);
  const [alert, setAlert] = useState<{ tone: "verified" | "danger" | "info"; message: string } | null>(null);

  const handleSelect = (cita: Cita) => {
    setSelectedCita(cita);
    setView("detail");
  };

  const handleNew = () => {
    setEditing(false);
    setSelectedCita(null);
    setView("form");
  };

  const handleEdit = (cita: Cita) => {
    setEditing(true);
    setSelectedCita(cita);
    setView("form");
  };

  const handleCancel = async (cita: Cita) => {
    if (!confirm(`¿Cancelar la cita de ${cita.estudiante} del ${cita.fecha}?`)) return;
    try {
      await api.cancelCita(cita.id);
      setAlert({ tone: "verified", message: "Cita cancelada con éxito." });
      onRefresh();
      setView("list");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al cancelar la cita.";
      setAlert({ tone: "danger", message: msg });
    }
  };

  const handleSave = async (data: CitaFormData) => {
    try {
      if (editing && selectedCita) {
        await api.updateCita(selectedCita.id, data);
        setAlert({ tone: "verified", message: "Cita actualizada con éxito." });
      } else {
        await api.createCita(data);
        setAlert({ tone: "verified", message: "Cita agendada con éxito." });
      }
      onRefresh();
      setView("list");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al guardar la cita.";
      setAlert({ tone: "danger", message: msg });
    }
  };

  const handleSeguimiento = async (id: string | number, data: SeguimientoPayload) => {
    try {
      await api.seguimientoCita(id, data);
      onRefresh();
      const updated = await api.getCita(id);
      setSelectedCita(updated);
      setAlert({ tone: "verified", message: "Seguimiento guardado correctamente." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al guardar seguimiento.";
      setAlert({ tone: "danger", message: msg });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-ink">Gestión de Citas</h2>
          <p className="mt-1 text-sm text-ink-muted">
            Planificación y seguimiento directo de reuniones con padres de familia y estudiantes.
          </p>
        </div>
        {view !== "form" && (
          <Button onClick={handleNew} variant="primary">
            + Nueva Cita
          </Button>
        )}
      </div>

      {alert && (
        <Alert
          tone={alert.tone}
          className="cursor-pointer"
          onClick={() => setAlert(null)}
          title={alert.tone === "verified" ? "Operación exitosa" : "Error"}
        >
          {alert.message}
        </Alert>
      )}

      {view === "list" && (
        <CitasList
          citas={citas}
          loading={loading}
          onSelect={handleSelect}
          onEdit={handleEdit}
          onCancel={handleCancel}
          onRefresh={onRefresh}
        />
      )}

      {view === "form" && (
        <CitaForm
          cita={selectedCita}
          editing={editing}
          onSave={handleSave}
          onCancel={() => setView("list")}
        />
      )}

      {view === "detail" && selectedCita && (
        <CitaDetail
          cita={selectedCita}
          onEdit={() => handleEdit(selectedCita)}
          onCancel={() => handleCancel(selectedCita)}
          onSeguimiento={handleSeguimiento}
          onBack={() => setView("list")}
        />
      )}
    </div>
  );
}
