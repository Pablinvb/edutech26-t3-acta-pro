"use client";

import React, { useState, useEffect, useCallback } from "react";
import type { Docente, Horario } from "@/lib/agenda/types";
import { api } from "@/lib/agenda/client";
import DocentesList from "./docentes-list";
import HorariosView from "./horarios-view";
import { Alert } from "@/components/ui/alert";

export default function InstitucionPage() {
  const [tab, setTab] = useState<"docentes" | "horarios">("docentes");
  const [docentes, setDocentes] = useState<Docente[]>([]);
  const [horarios, setHorarios] = useState<Horario[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDocentes = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getDocentes();
      setDocentes(data);
      setError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al cargar docentes.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHorarios = useCallback(async (params: { docente?: string; curso?: string; dia?: string } = {}) => {
    setLoading(true);
    try {
      const data = await api.getHorarios(params);
      setHorarios(data);
      setError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al cargar horarios.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function fetchData() {
      setLoading(true);
      try {
        if (tab === "docentes") {
          const data = await api.getDocentes();
          if (!ignore) {
            setDocentes(data);
            setError(null);
          }
        } else {
          const data = await api.getHorarios();
          if (!ignore) {
            setHorarios(data);
            setError(null);
          }
        }
      } catch (err: unknown) {
        if (!ignore) {
          const msg = err instanceof Error ? err.message : "Error al cargar datos.";
          setError(msg);
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    fetchData();
    return () => {
      ignore = true;
    };
  }, [tab]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-ink">Institución Educativa</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Consulta de personal docente y distribución de horarios académicos por nivel y paralelo.
        </p>
      </div>

      <div className="flex border-b border-line gap-2">
        <button
          type="button"
          className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
            tab === "docentes"
              ? "border-brand-500 text-brand-300"
              : "border-transparent text-ink-muted hover:text-ink"
          }`}
          onClick={() => setTab("docentes")}
        >
          👩‍🏫 Docentes
        </button>
        <button
          type="button"
          className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
            tab === "horarios"
              ? "border-brand-500 text-brand-300"
              : "border-transparent text-ink-muted hover:text-ink"
          }`}
          onClick={() => setTab("horarios")}
        >
          📅 Horarios
        </button>
      </div>

      {error && (
        <Alert tone="danger" title="Atención">
          {error}
        </Alert>
      )}

      {tab === "docentes" && (
        <DocentesList docentes={docentes} loading={loading} onRefresh={loadDocentes} />
      )}
      {tab === "horarios" && (
        <HorariosView horarios={horarios} loading={loading} onRefresh={() => loadHorarios()} />
      )}
    </div>
  );
}
