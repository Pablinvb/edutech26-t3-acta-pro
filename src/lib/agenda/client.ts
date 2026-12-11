import type { Cita, CitaFormData, DisponibilidadSlot, Docente, Horario, SeguimientoPayload } from "./types";
import { MOCK_CITAS, MOCK_DOCENTES, MOCK_HORARIOS, getMockDisponibilidad } from "./mock-data";

const REMOTE_URL = "https://upgraded-space-guacamole-77v6wj7qxppw3pqqv-3001.app.github.dev";

function getBaseUrl(): string {
  // En el navegador preferimos ruta relativa para pasar por los rewrites de Next.js
  if (typeof window !== "undefined") {
    return "";
  }
  if (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_AGENDA_API_URL) {
    return process.env.NEXT_PUBLIC_AGENDA_API_URL.replace(/\/$/, "");
  }
  return REMOTE_URL;
}

async function fetchWithFallback(path: string, options?: RequestInit): Promise<Response> {
  const primaryBase = getBaseUrl();
  const primaryUrl = `${primaryBase}${path}`;
  try {
    const res = await fetch(primaryUrl, options);
    if (res.ok) return res;
    // Si la llamada relativa falló con 404/502, intentar con la URL remota directa
    if (primaryBase !== REMOTE_URL) {
      const directRes = await fetch(`${REMOTE_URL}${path}`, options);
      if (directRes.ok) return directRes;
    }
    return res;
  } catch (err) {
    if (primaryBase !== REMOTE_URL) {
      try {
        const directRes = await fetch(`${REMOTE_URL}${path}`, options);
        if (directRes.ok) return directRes;
      } catch {
        // ignore
      }
    }
    throw err;
  }
}

// Memoria local de respaldo en caso de que el endpoint remoto no esté activo o devuelva error
let localCitas: Cita[] = [...MOCK_CITAS];

async function handleResponse<T>(res: Response, fallback: () => T): Promise<T> {
  if (!res.ok) {
    console.warn(`[Agenda API] Error ${res.status}: ${res.statusText}. Usando datos locales.`);
    return fallback();
  }
  try {
    return await res.json();
  } catch {
    return fallback();
  }
}

export const api = {
  async getCitas(filters?: { fecha?: string; estudiante?: string; estado?: string }): Promise<Cita[]> {
    const query = new URLSearchParams();
    if (filters?.fecha) query.set("fecha", filters.fecha);
    if (filters?.estudiante) query.set("estudiante", filters.estudiante);
    if (filters?.estado) query.set("estado", filters.estado);

    const qs = query.toString();
    const path = `/api/citas${qs ? `?${qs}` : ""}`;

    try {
      const res = await fetchWithFallback(path, {
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse<Cita[]>(res, () => {
        return localCitas.filter((c) => {
          if (filters?.fecha && c.fecha !== filters.fecha) return false;
          if (filters?.estudiante && !c.estudiante.toLowerCase().includes(filters.estudiante.toLowerCase())) return false;
          if (filters?.estado && c.estado !== filters.estado) return false;
          return true;
        });
      });
    } catch {
      return localCitas.filter((c) => {
        if (filters?.fecha && c.fecha !== filters.fecha) return false;
        if (filters?.estudiante && !c.estudiante.toLowerCase().includes(filters.estudiante.toLowerCase())) return false;
        if (filters?.estado && c.estado !== filters.estado) return false;
        return true;
      });
    }
  },

  async getCita(id: string | number): Promise<Cita> {
    const path = `/api/citas/${id}`;

    try {
      const res = await fetchWithFallback(path, {
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse<Cita>(res, () => {
        const found = localCitas.find((c) => String(c.id) === String(id));
        if (!found) throw new Error(`Cita no encontrada: ${id}`);
        return found;
      });
    } catch {
      const found = localCitas.find((c) => String(c.id) === String(id));
      if (!found) throw new Error(`Cita no encontrada: ${id}`);
      return found;
    }
  },

  async createCita(data: CitaFormData): Promise<Cita> {
    const path = `/api/citas`;

    try {
      const res = await fetchWithFallback(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return await handleResponse<Cita>(res, () => {
        const newCita: Cita = {
          id: Date.now(),
          ...data,
          estado: "confirmada",
          estado_seguimiento: "pendiente",
          notas_seguimiento: "",
          created_at: new Date().toISOString().replace("T", " ").substring(0, 16),
          updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
        };
        localCitas = [newCita, ...localCitas];
        return newCita;
      });
    } catch {
      const newCita: Cita = {
        id: Date.now(),
        ...data,
        estado: "confirmada",
        estado_seguimiento: "pendiente",
        notas_seguimiento: "",
        created_at: new Date().toISOString().replace("T", " ").substring(0, 16),
        updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
      };
      localCitas = [newCita, ...localCitas];
      return newCita;
    }
  },

  async updateCita(id: string | number, data: Partial<CitaFormData> | Partial<Cita>): Promise<Cita> {
    const path = `/api/citas/${id}`;

    try {
      const res = await fetchWithFallback(path, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return await handleResponse<Cita>(res, () => {
        const index = localCitas.findIndex((c) => String(c.id) === String(id));
        if (index === -1) throw new Error(`Cita no encontrada: ${id}`);
        const updated = {
          ...localCitas[index],
          ...data,
          updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
        };
        localCitas[index] = updated;
        return updated;
      });
    } catch {
      const index = localCitas.findIndex((c) => String(c.id) === String(id));
      if (index === -1) throw new Error(`Cita no encontrada: ${id}`);
      const updated = {
        ...localCitas[index],
        ...data,
        updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
      };
      localCitas[index] = updated;
      return updated;
    }
  },

  async deleteCita(id: string | number): Promise<{ message?: string; cita?: Cita; success?: boolean }> {
    const path = `/api/citas/${id}`;

    try {
      const res = await fetchWithFallback(path, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse(res, () => {
        let updatedCita: Cita | undefined;
        localCitas = localCitas.map((c) => {
          if (String(c.id) === String(id)) {
            updatedCita = { ...c, estado: "cancelada" };
            return updatedCita;
          }
          return c;
        });
        return { message: "Cita cancelada", cita: updatedCita, success: true };
      });
    } catch {
      let updatedCita: Cita | undefined;
      localCitas = localCitas.map((c) => {
        if (String(c.id) === String(id)) {
          updatedCita = { ...c, estado: "cancelada" };
          return updatedCita;
        }
        return c;
      });
      return { message: "Cita cancelada", cita: updatedCita, success: true };
    }
  },

  async cancelCita(id: string | number): Promise<{ message?: string; cita?: Cita; success?: boolean }> {
    return this.deleteCita(id);
  },

  async updateSeguimiento(id: string | number, data: SeguimientoPayload): Promise<Cita> {
    const path = `/api/citas/${id}/seguimiento`;

    try {
      const res = await fetchWithFallback(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return await handleResponse<Cita>(res, () => {
        const index = localCitas.findIndex((c) => String(c.id) === String(id));
        if (index === -1) throw new Error(`Cita no encontrada: ${id}`);
        const updated: Cita = {
          ...localCitas[index],
          estado_seguimiento: data.estado_seguimiento,
          notas_seguimiento: data.notas_seguimiento,
          updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
        };
        localCitas[index] = updated;
        return updated;
      });
    } catch {
      const index = localCitas.findIndex((c) => String(c.id) === String(id));
      if (index === -1) throw new Error(`Cita no encontrada: ${id}`);
      const updated: Cita = {
        ...localCitas[index],
        estado_seguimiento: data.estado_seguimiento,
        notas_seguimiento: data.notas_seguimiento,
        updated_at: new Date().toISOString().replace("T", " ").substring(0, 16),
      };
      localCitas[index] = updated;
      return updated;
    }
  },

  async seguimientoCita(id: string | number, data: SeguimientoPayload): Promise<Cita> {
    return this.updateSeguimiento(id, data);
  },

  async getDocentes(): Promise<Docente[]> {
    const path = `/api/docentes`;

    try {
      const res = await fetchWithFallback(path, {
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse<Docente[]>(res, () => MOCK_DOCENTES);
    } catch {
      return MOCK_DOCENTES;
    }
  },

  async getHorarios(filters?: { docente?: string; curso?: string; dia?: string }): Promise<Horario[]> {
    const query = new URLSearchParams();
    if (filters?.docente) query.set("docente", filters.docente);
    if (filters?.curso) query.set("curso", filters.curso);
    if (filters?.dia) query.set("dia", filters.dia);

    const qs = query.toString();
    const path = `/api/horarios${qs ? `?${qs}` : ""}`;

    try {
      const res = await fetchWithFallback(path, {
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse<Horario[]>(res, () => {
        return MOCK_HORARIOS.filter((h) => {
          if (filters?.docente && h.docente_codigo !== filters.docente) return false;
          if (filters?.curso && !h.curso.toLowerCase().includes(filters.curso.toLowerCase())) return false;
          if (filters?.dia && h.dia.toLowerCase() !== filters.dia.toLowerCase()) return false;
          return true;
        });
      });
    } catch {
      return MOCK_HORARIOS.filter((h) => {
        if (filters?.docente && h.docente_codigo !== filters.docente) return false;
        if (filters?.curso && !h.curso.toLowerCase().includes(filters.curso.toLowerCase())) return false;
        if (filters?.dia && h.dia.toLowerCase() !== filters.dia.toLowerCase()) return false;
        return true;
      });
    }
  },

  async getDisponibilidad(fecha: string): Promise<{ slots: DisponibilidadSlot[] }> {
    const path = `/api/disponibilidad?fecha=${encodeURIComponent(fecha)}`;

    try {
      const res = await fetchWithFallback(path, {
        headers: { "Content-Type": "application/json" },
      });
      return await handleResponse<{ slots: DisponibilidadSlot[] }>(res, () => getMockDisponibilidad(fecha));
    } catch {
      return getMockDisponibilidad(fecha);
    }
  },
};
