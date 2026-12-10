import { describe, expect, it } from "vitest";
import { api } from "@/lib/agenda/client";
import { MOCK_DOCENTES } from "@/lib/agenda/mock-data";

describe("Agenda API Client & Mocks", () => {
  it("obtiene el catálogo de docentes", async () => {
    const docentes = await api.getDocentes();
    expect(docentes).toBeDefined();
    expect(docentes.length).toBeGreaterThanOrEqual(MOCK_DOCENTES.length);
    expect(docentes[0]).toHaveProperty("codigo");
    expect(docentes[0]).toHaveProperty("nombre_ficticio");
  });

  it("obtiene horarios con filtros", async () => {
    const horarios = await api.getHorarios({ dia: "lunes" });
    expect(horarios).toBeDefined();
    horarios.forEach((h) => {
      expect(h.dia.toLowerCase()).toBe("lunes");
    });
  });

  it("obtiene disponibilidad de slots para una fecha", async () => {
    const { slots } = await api.getDisponibilidad("2026-12-01");
    expect(slots).toBeDefined();
    expect(slots.length).toBeGreaterThan(0);
    expect(slots[0]).toHaveProperty("hora");
    expect(slots[0]).toHaveProperty("disponible");
  });

  it("permite el ciclo completo de creación, consulta, seguimiento y cancelación de cita", async () => {
    const nuevaCita = await api.createCita({
      estudiante: "Carlos Pruebas",
      representante: "Ana Pruebas",
      telefono: "0999999999",
      motivo: "Revisión de examen",
      fecha: "2026-12-10",
      hora: "09:00",
      duracion_min: 30,
    });

    expect(nuevaCita).toBeDefined();
    expect(nuevaCita.estudiante).toBe("Carlos Pruebas");

    const consultada = await api.getCita(nuevaCita.id);
    expect(consultada.id).toBe(nuevaCita.id);

    const conSeguimiento = await api.seguimientoCita(nuevaCita.id, {
      estado_seguimiento: "asistio",
      notas_seguimiento: "Se revisó la prueba y se coordinaron refuerzos.",
    });
    expect(conSeguimiento.estado_seguimiento).toBe("asistio");
    expect(conSeguimiento.notas_seguimiento).toContain("refuerzos");

    const cancelada = await api.cancelCita(nuevaCita.id);
    expect(cancelada).toBeDefined();
    expect(cancelada.message || cancelada.cita || cancelada.success).toBeTruthy();
  });
});
