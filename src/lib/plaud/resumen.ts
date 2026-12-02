/**
 * Lectura del contenido que PLAUD entrega sobre una grabación.
 *
 * ## Por qué este módulo existe
 *
 * Porque la diarización de Deepgram puede fallar, y en la reunión que motivó
 * esto falló del todo: devolvió **cinco** intervenciones y dos voces para 134
 * minutos con nueve personas presentes, con una sola voz acumulando toda la
 * reunión. Atribuir nada con eso sería inventar.
 *
 * PLAUD, sobre la misma grabación, entrega por su CLI oficial:
 *
 * - una transcripción pulida con **1396 intervenciones y diez voces**,
 * - un esquema con los bloques temáticos y sus marcas de tiempo,
 * - y un resumen estructurado con secciones y tareas.
 *
 * Nada de eso cuesta una llamada nueva: ya está hecho en el dispositivo. Lo que
 * faltaba era leerlo.
 *
 * ## Lo que este módulo no hace
 *
 * **No decide quién es cada interlocutor.** PLAUD numera voces; poner nombres
 * es un juicio que corresponde a la persona que estuvo en la reunión. Aquí solo
 * se separan las intervenciones y se conserva la etiqueta tal cual, para que
 * la pantalla pueda ofrecer la correspondencia sin presuponerla.
 *
 * Y **no mezcla las fuentes**. Cada pieza conserva de dónde viene, porque un
 * acta que no puede decir si una frase salió de la transcripción o del resumen
 * no es verificable.
 */

/** Una intervención de la transcripción pulida de PLAUD. */
export interface IntervencionPlaud {
  /** Segundos desde el inicio de la grabación. */
  inicioSegundos: number;
  finSegundos: number;
  /**
   * La etiqueta de voz tal como PLAUD la escribe: «Interlocutor 3».
   *
   * Se conserva literal a propósito. Traducirla o renumerarla rompería la
   * correspondencia que la persona establece en la pantalla de hablantes.
   */
  interlocutor: string;
  texto: string;
}

/** Un bloque temático del esquema de PLAUD. */
export interface BloqueTematico {
  inicioSegundos: number;
  finSegundos: number;
  titulo: string;
}

/** Una tarea del resumen, con el responsable tal como se mencionó. */
export interface TareaDelResumen {
  /**
   * El responsable **tal como aparece**: «dirección (equipo directivo)»,
   * «responsable de pagos».
   *
   * Casi nunca es una persona, y eso es un dato, no un defecto: un colectivo
   * no puede responder de una tarea. Se conserva el texto y la pantalla pide
   * la asignación nominal.
   */
  responsableMencionado: string;
  acciones: string[];
}

/** Una sección temática del resumen. */
export interface SeccionDelResumen {
  titulo: string;
  /** Párrafos de la sección, sin los adornos del formato de PLAUD. */
  parrafos: string[];
  /** Puntos de la lista, si los hay. */
  puntos: string[];
}

export interface ResumenPlaud {
  /** El párrafo de cabecera, antes de la primera sección. */
  resumenGeneral: string;
  secciones: SeccionDelResumen[];
  tareas: TareaDelResumen[];
}

/**
 * Convierte `M:SS` o `H:MM:SS` a segundos.
 *
 * PLAUD escribe los minutos sin tope: `[103:26 - 108:46]` son los minutos 103 y
 * 108, no una hora. Interpretarlo como `HH:MM` colocaría media reunión en el
 * sitio equivocado.
 */
export function aSegundos(marca: string): number | null {
  const partes = marca.trim().split(":");
  if (partes.length < 2 || partes.length > 3) return null;
  const numeros = partes.map((p) => Number(p));
  if (numeros.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (numeros.length === 2) {
    const [minutos, segundos] = numeros;
    if (segundos >= 60) return null;
    return minutos * 60 + segundos;
  }
  const [horas, minutos, segundos] = numeros;
  if (minutos >= 60 || segundos >= 60) return null;
  return horas * 3600 + minutos * 60 + segundos;
}

/** `[00:05 - 00:16] Interlocutor 2: texto` */
const LINEA_INTERVENCION = /^\[(\d{1,4}:\d{2}(?::\d{2})?)\s*-\s*(\d{1,4}:\d{2}(?::\d{2})?)\]\s*([^:]{1,60}?):\s*(.*)$/;

/** `[00:24 - 01:49] Título del bloque` */
const LINEA_BLOQUE = /^\[(\d{1,4}:\d{2}(?::\d{2})?)\s*-\s*(\d{1,4}:\d{2}(?::\d{2})?)\]\s*(.+)$/;

/**
 * Lee la transcripción pulida de PLAUD.
 *
 * Tolera la cabecera que el CLI imprime y las líneas en blanco. Una línea que
 * no encaje **se descarta en silencio en lugar de adivinarse**: media línea mal
 * interpretada dentro de un acta es peor que una línea de menos, y lo que se
 * pierde queda visible al comparar el recuento con el total.
 */
export function intervencionesDePlaud(texto: string): IntervencionPlaud[] {
  const salida: IntervencionPlaud[] = [];

  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim();
    if (!linea) continue;
    const encaje = LINEA_INTERVENCION.exec(linea);
    if (!encaje) continue;

    const inicioSegundos = aSegundos(encaje[1]);
    const finSegundos = aSegundos(encaje[2]);
    if (inicioSegundos === null || finSegundos === null) continue;
    if (finSegundos < inicioSegundos) continue;

    const interlocutor = encaje[3].trim();
    const contenido = encaje[4].trim();
    if (!interlocutor || !contenido) continue;

    salida.push({ inicioSegundos, finSegundos, interlocutor, texto: contenido });
  }

  return salida;
}

/** Las voces distintas que PLAUD distinguió, en el orden en que aparecen. */
export function interlocutoresDe(intervenciones: IntervencionPlaud[]): string[] {
  const vistos: string[] = [];
  for (const i of intervenciones) if (!vistos.includes(i.interlocutor)) vistos.push(i.interlocutor);
  return vistos;
}

/**
 * Lee el esquema temático de PLAUD.
 *
 * Se distingue de la transcripción por no llevar etiqueta de voz: la misma
 * línea con `Interlocutor 2:` es una intervención, y sin ella es un bloque.
 */
export function bloquesDelEsquema(texto: string): BloqueTematico[] {
  const salida: BloqueTematico[] = [];

  for (const cruda of texto.split(/\r?\n/)) {
    const linea = cruda.trim();
    if (!linea) continue;
    // Si encaja como intervención, no es un bloque del esquema.
    if (LINEA_INTERVENCION.test(linea)) continue;
    const encaje = LINEA_BLOQUE.exec(linea);
    if (!encaje) continue;

    const inicioSegundos = aSegundos(encaje[1]);
    const finSegundos = aSegundos(encaje[2]);
    if (inicioSegundos === null || finSegundos === null || finSegundos < inicioSegundos) continue;

    const titulo = encaje[3].trim();
    if (!titulo) continue;

    salida.push({ inicioSegundos, finSegundos, titulo });
  }

  return salida;
}

/**
 * Quita los adornos del formato de PLAUD sin tocar el texto.
 *
 * PLAUD intercala tarjetas propias como `[](plaud://image?...)` y marca con
 * `**` lo que considera importante. Ninguna de las dos cosas significa nada
 * fuera de su aplicación, y dejarlas convertiría el acta en un documento con
 * basura de formato.
 */
export function limpiarAdornos(linea: string): string {
  return linea
    .replace(/\[\]\(plaud:\/\/[^)]*\)/g, "")
    .replace(/\*\*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const ENCABEZADO = /^#{1,4}\s+(.*)$/;
const PUNTO = /^[-*]\s+(.*)$/;
/** `**@dirección (equipo directivo)**` o `@responsable de pagos` */
const MENCION = /^(?:\*\*)?@([^*]+?)(?:\*\*)?$/;
/** El encabezado bajo el que PLAUD agrupa las tareas. */
const SECCION_TAREAS = /^tareas?\s+pendientes?$/i;

/**
 * Lee el resumen estructurado de PLAUD.
 *
 * Devuelve sus secciones tal como están, y aparte las tareas con el responsable
 * **mencionado**, sin resolverlo. El resumen de la reunión real agrupa las
 * tareas bajo menciones como `@dirección (equipo directivo)`, que no son
 * personas: convertirlas en una asignación nominal sería inventar a quién se le
 * pide cuentas.
 */
export function analizarResumen(markdown: string): ResumenPlaud {
  const secciones: SeccionDelResumen[] = [];
  const tareas: TareaDelResumen[] = [];
  const cabecera: string[] = [];

  let actual: SeccionDelResumen | null = null;
  let enTareas = false;
  let tareaActual: TareaDelResumen | null = null;

  const cerrarTarea = () => {
    if (tareaActual && tareaActual.acciones.length > 0) tareas.push(tareaActual);
    tareaActual = null;
  };
  const cerrarSeccion = () => {
    if (actual && (actual.parrafos.length > 0 || actual.puntos.length > 0)) secciones.push(actual);
    actual = null;
  };

  for (const cruda of markdown.split(/\r?\n/)) {
    const sinAdornos = limpiarAdornos(cruda);
    const linea = cruda.trim();
    if (!sinAdornos) continue;

    const encabezado = ENCABEZADO.exec(linea);
    if (encabezado) {
      const titulo = limpiarAdornos(encabezado[1]);
      cerrarTarea();
      cerrarSeccion();
      if (SECCION_TAREAS.test(titulo)) {
        enTareas = true;
      } else {
        enTareas = false;
        actual = { titulo, parrafos: [], puntos: [] };
      }
      continue;
    }

    if (enTareas) {
      const mencion = MENCION.exec(linea);
      if (mencion) {
        cerrarTarea();
        tareaActual = { responsableMencionado: limpiarAdornos(mencion[1]), acciones: [] };
        continue;
      }
      const punto = PUNTO.exec(sinAdornos);
      if (punto && tareaActual) {
        tareaActual.acciones.push(punto[1].trim());
        continue;
      }
      if (tareaActual && sinAdornos) tareaActual.acciones.push(sinAdornos);
      continue;
    }

    const punto = PUNTO.exec(sinAdornos);
    if (actual) {
      if (punto) actual.puntos.push(punto[1].trim());
      else actual.parrafos.push(sinAdornos);
      continue;
    }

    // Antes de la primera sección: es el resumen general.
    if (!punto) cabecera.push(sinAdornos);
  }

  cerrarTarea();
  cerrarSeccion();

  return { resumenGeneral: cabecera.join(" ").trim(), secciones, tareas };
}

/**
 * Extrae el resumen del JSON que entrega `plaud summary --json`.
 *
 * El CLI imprime una cabecera antes del JSON, así que se busca el inicio de la
 * estructura en lugar de confiar en que la salida empiece por `[`.
 *
 * Devuelve `null` cuando no hay nota de resumen, que es distinto de un resumen
 * vacío: lo primero significa que PLAUD todavía no lo generó, y la pantalla
 * debe decirlo en lugar de mostrar un hueco.
 */
export function resumenDelJson(salida: string): { texto: string; dataId: string | null } | null {
  const inicio = salida.search(/[[{]/);
  if (inicio < 0) return null;

  let datos: unknown;
  try {
    datos = JSON.parse(salida.slice(inicio));
  } catch {
    return null;
  }

  const contenedor = datos as { note_list?: unknown[]; data?: unknown[] };
  const lista: unknown[] = Array.isArray(datos)
    ? datos
    : Array.isArray(contenedor.note_list)
      ? contenedor.note_list
      : Array.isArray(contenedor.data)
        ? contenedor.data
        : [datos];

  for (const nota of lista) {
    const n = nota as { data_content?: unknown; data_id?: unknown; data_type?: unknown };
    if (typeof n.data_content === "string" && n.data_content.trim()) {
      return {
        texto: n.data_content,
        dataId: typeof n.data_id === "string" ? n.data_id : null,
      };
    }
  }

  return null;
}
