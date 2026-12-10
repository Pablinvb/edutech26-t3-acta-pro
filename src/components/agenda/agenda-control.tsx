"use client";

import React, { useState, useEffect, useCallback } from "react";
import type { Cita } from "@/lib/agenda/types";
import { api } from "@/lib/agenda/client";
import Dashboard from "./dashboard";
import CitasPage from "./citas-page";
import InstitucionPage from "./institucion-page";
import { Alert } from "@/components/ui/alert";

export default function AgendaControl() {
  const [page, setPage] = useState<"dashboard" | "citas" | "institucion">("dashboard");
  const [citas, setCitas] = useState<Cita[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCitas = useCallback(async (params = {}) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCitas(params);
      setCitas(data || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error al cargar citas";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const data = await api.getCitas({});
        if (!ignore) {
          setCitas(data || []);
        }
      } catch (err: unknown) {
        if (!ignore) {
          const msg = err instanceof Error ? err.message : "Error al cargar citas";
          setError(msg);
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    init();
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Encabezado principal */}
      <header className="flex flex-col gap-4 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink flex items-center gap-2">
            <span>📋</span> Agendador
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Control de agenda, citas escolares, disponibilidad y horarios institucionales.
          </p>
        </div>

        {/* Pestañas de navegación */}
        <nav aria-label="Navegación de agenda" className="flex items-center gap-2">
          <button
            type="button"
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
              page === "dashboard"
                ? "bg-brand-500 text-white shadow-[0_10px_25px_-10px_rgba(31,111,235,0.8)]"
                : "border border-line bg-surface/70 text-ink-muted hover:bg-surface-raised hover:text-ink"
            }`}
            onClick={() => setPage("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
              page === "citas"
                ? "bg-brand-500 text-white shadow-[0_10px_25px_-10px_rgba(31,111,235,0.8)]"
                : "border border-line bg-surface/70 text-ink-muted hover:bg-surface-raised hover:text-ink"
            }`}
            onClick={() => setPage("citas")}
          >
            Citas
            {citas.length > 0 && (
              <span className="ml-2 rounded-full bg-surface-inset px-2 py-0.5 text-xs text-brand-300">
                {citas.length}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
              page === "institucion"
                ? "bg-brand-500 text-white shadow-[0_10px_25px_-10px_rgba(31,111,235,0.8)]"
                : "border border-line bg-surface/70 text-ink-muted hover:bg-surface-raised hover:text-ink"
            }`}
            onClick={() => setPage("institucion")}
          >
            Institución
          </button>
        </nav>
      </header>

      {/* Área principal */}
      <main className="space-y-6">
        {error && (
          <Alert tone="danger" title="Atención">
            ⚠️ {error}
          </Alert>
        )}

        {page === "dashboard" && (
          <Dashboard citas={citas} loading={loading} onRefresh={() => loadCitas()} />
        )}
        {page === "citas" && (
          <CitasPage
            citas={citas}
            loading={loading}
            onRefresh={() => loadCitas()}
          />
        )}
        {page === "institucion" && <InstitucionPage />}
      </main>

      {/* Pie institucional */}
      <footer className="border-t border-line pt-4 text-center text-xs text-ink-subtle">
        <p>Technoloqie © 2026 · Sistema de Agendamiento</p>
      </footer>
    </div>
  );
}
