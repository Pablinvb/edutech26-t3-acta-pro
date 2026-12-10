export interface Cita {
  id: number | string;
  estudiante: string;
  representante: string;
  telefono: string;
  motivo: string;
  fecha: string;
  hora: string;
  duracion_min: number;
  estado?: "pendiente" | "confirmada" | "cancelada" | "completada" | string;
  estado_seguimiento?: "pendiente" | "asistio" | "no_asistio" | "reagendar" | string;
  notas_seguimiento?: string;
  created_at?: string;
  updated_at?: string;
}

export interface CitaFormData {
  estudiante: string;
  representante: string;
  telefono: string;
  motivo: string;
  fecha: string;
  hora: string;
  duracion_min: number;
}

export interface DisponibilidadSlot {
  hora: string;
  disponible: boolean;
}

export interface Docente {
  codigo: string;
  nombre_ficticio: string;
  materia_principal: string;
}

export interface Horario {
  id: number | string;
  dia: string;
  hora_inicio: string;
  hora_fin: string;
  materia: string;
  curso: string;
  paralelo: string;
  docente_codigo: string;
  docente_nombre?: string;
}

export interface SeguimientoPayload {
  estado_seguimiento: string;
  notas_seguimiento: string;
}
