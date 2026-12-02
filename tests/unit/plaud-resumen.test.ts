import { describe, expect, it } from "vitest";

import {
  aSegundos,
  analizarResumen,
  bloquesDelEsquema,
  interlocutoresDe,
  intervencionesDePlaud,
  limpiarAdornos,
  resumenDelJson,
} from "@/lib/plaud/resumen";

/**
 * Lectura del contenido que PLAUD entrega sobre una grabación.
 *
 * ## Por qué estas pruebas usan datos inventados
 *
 * El resumen de la reunión real contiene diagnósticos médicos de estudiantes
 * con nombre y apellido. Esa información **no entra en el repositorio** ni como
 * dato de prueba: las muestras de aquí reproducen el formato de PLAUD con
 * contenido ficticio.
 *
 * ## Qué se está protegiendo
 *
 * Que el acta pueda decir de dónde salió cada cosa. Si el analizador se come
 * una intervención, renumera una voz o convierte «@dirección» en una persona,
 * el acta afirma algo que nadie dijo. De ahí que se compruebe la fidelidad,
 * no solo que el analizador no se caiga.
 */

const TRANSCRIPCION = `
Transcript: 11-30 Reunión ficticia de prueba

[00:00 - 00:04] Interlocutor 1: Empezamos con el primer punto.
[00:05 - 00:08] Interlocutor 2: Yo tengo un caso que plantear.
[00:09 - 00:11] Interlocutor 1: Adelante.
[00:11 - 00:16] Interlocutor 3: Traigo el informe de la semana.
[103:26 - 108:46] Interlocutor 2: Cerramos con la planificación de diciembre.
`;

const ESQUEMA = `
Transcript: 11-30 Reunión ficticia de prueba

[00:05 - 00:16] Solicitud de reingreso
[00:24 - 01:49] Casos de acompañamiento
[04:23 - 14:51] Calendario y actividades
[103:26 - 108:46] Competencia internacional
`;

const RESUMEN = `[](plaud://image?type=summaryCard&id=c_0000)

[](plaud://highlight-card?title=Resumen%20general&detail=Detalle)
**Una reunión de coordinación entre responsables de áreas** revisó el calendario escolar y varias actividades.

## Calendario escolar

Se trataron las fechas de evaluación y las comunicaciones a las familias.

- **Evaluaciones**: pendientes de confirmar con cada sede.
- **Comunicados**: se enviarán tras la confirmación.

## Plan lector

Se programó una revisión del plan lector de primaria.

## Tareas pendientes

**@dirección (equipo directivo)**

- Confirmar las fechas de evaluación.
- Revisar el plan de contingencia.

**@responsable de pagos**

- Revisar los convenios registrados.
`;

describe("marcas de tiempo de PLAUD", () => {
  it("lee minutos y segundos", () => {
    expect(aSegundos("00:00")).toBe(0);
    expect(aSegundos("01:30")).toBe(90);
  });

  it("no interpreta los minutos como horas", () => {
    // PLAUD escribe los minutos sin tope: `103:26` es el minuto 103, no una
    // hora y tres minutos. Confundirlo colocaría media reunión en otro sitio.
    expect(aSegundos("103:26")).toBe(103 * 60 + 26);
    expect(aSegundos("134:00")).toBe(8040);
  });

  it("acepta el formato con horas cuando lo trae", () => {
    expect(aSegundos("2:14:00")).toBe(2 * 3600 + 14 * 60);
  });

  it("rechaza lo que no es una marca de tiempo", () => {
    expect(aSegundos("")).toBeNull();
    expect(aSegundos("12")).toBeNull();
    expect(aSegundos("01:75")).toBeNull();
    expect(aSegundos("1:70:00")).toBeNull();
    expect(aSegundos("a:bc")).toBeNull();
  });
});

describe("intervenciones de la transcripción pulida", () => {
  const intervenciones = intervencionesDePlaud(TRANSCRIPCION);

  it("lee todas las intervenciones y ninguna de más", () => {
    expect(intervenciones).toHaveLength(5);
  });

  it("descarta la cabecera que imprime el CLI", () => {
    expect(intervenciones.some((i) => i.texto.includes("Transcript:"))).toBe(false);
  });

  it("conserva el texto literal, sin recortarlo", () => {
    expect(intervenciones[0]).toEqual({
      inicioSegundos: 0,
      finSegundos: 4,
      interlocutor: "Interlocutor 1",
      texto: "Empezamos con el primer punto.",
    });
  });

  it("conserva la etiqueta de voz tal como PLAUD la escribe", () => {
    // Renumerarla o traducirla rompería la correspondencia que la persona
    // establece en la pantalla de hablantes.
    expect(intervenciones.map((i) => i.interlocutor)).toEqual([
      "Interlocutor 1",
      "Interlocutor 2",
      "Interlocutor 1",
      "Interlocutor 3",
      "Interlocutor 2",
    ]);
  });

  it("sitúa bien una intervención con minutos de tres cifras", () => {
    const ultima = intervenciones[4];
    expect(ultima.inicioSegundos).toBe(103 * 60 + 26);
    expect(ultima.finSegundos).toBe(108 * 60 + 46);
  });

  it("enumera las voces distintas en el orden en que aparecen", () => {
    expect(interlocutoresDe(intervenciones)).toEqual([
      "Interlocutor 1",
      "Interlocutor 2",
      "Interlocutor 3",
    ]);
  });

  it("no inventa nada con una entrada vacía o sin formato", () => {
    expect(intervencionesDePlaud("")).toEqual([]);
    expect(intervencionesDePlaud("texto cualquiera sin marcas")).toEqual([]);
  });

  it("descarta una intervención cuyo final precede a su inicio", () => {
    expect(intervencionesDePlaud("[02:00 - 01:00] Interlocutor 1: imposible")).toEqual([]);
  });

  it("descarta una intervención sin texto en lugar de guardarla vacía", () => {
    expect(intervencionesDePlaud("[00:01 - 00:02] Interlocutor 1:")).toEqual([]);
  });

  it("conserva los dos puntos que forman parte del contenido", () => {
    const [una] = intervencionesDePlaud("[00:01 - 00:05] Interlocutor 4: Acuerdo: revisar el plan.");
    expect(una.interlocutor).toBe("Interlocutor 4");
    expect(una.texto).toBe("Acuerdo: revisar el plan.");
  });
});

describe("esquema temático", () => {
  const bloques = bloquesDelEsquema(ESQUEMA);

  it("lee los bloques con sus marcas de tiempo", () => {
    expect(bloques).toHaveLength(4);
    expect(bloques[0]).toEqual({ inicioSegundos: 5, finSegundos: 16, titulo: "Solicitud de reingreso" });
  });

  it("no confunde una intervención con un bloque", () => {
    // La diferencia es la etiqueta de voz: con ella es una intervención.
    expect(bloquesDelEsquema(TRANSCRIPCION)).toEqual([]);
  });
});

describe("limpieza de adornos", () => {
  it("quita las tarjetas propias de PLAUD", () => {
    expect(limpiarAdornos("[](plaud://image?type=summaryCard&id=c_01) Texto real")).toBe("Texto real");
  });

  it("quita el resaltado sin tocar las palabras", () => {
    expect(limpiarAdornos("**Evaluaciones**: pendientes de confirmar")).toBe(
      "Evaluaciones: pendientes de confirmar",
    );
  });
});

describe("resumen estructurado", () => {
  const resumen = analizarResumen(RESUMEN);

  it("separa el resumen general de las secciones", () => {
    expect(resumen.resumenGeneral).toContain("revisó el calendario escolar");
    expect(resumen.resumenGeneral).not.toContain("plaud://");
    expect(resumen.resumenGeneral).not.toContain("**");
  });

  it("lee las secciones temáticas con su título", () => {
    expect(resumen.secciones.map((s) => s.titulo)).toEqual(["Calendario escolar", "Plan lector"]);
  });

  it("separa párrafos de puntos dentro de cada sección", () => {
    const calendario = resumen.secciones[0];
    expect(calendario.parrafos).toEqual([
      "Se trataron las fechas de evaluación y las comunicaciones a las familias.",
    ]);
    expect(calendario.puntos).toEqual([
      "Evaluaciones: pendientes de confirmar con cada sede.",
      "Comunicados: se enviarán tras la confirmación.",
    ]);
  });

  it("no incluye «Tareas pendientes» entre las secciones", () => {
    expect(resumen.secciones.some((s) => /tareas/i.test(s.titulo))).toBe(false);
  });

  it("agrupa las tareas por el responsable mencionado", () => {
    expect(resumen.tareas).toHaveLength(2);
    expect(resumen.tareas[0].responsableMencionado).toBe("dirección (equipo directivo)");
    expect(resumen.tareas[0].acciones).toEqual([
      "Confirmar las fechas de evaluación.",
      "Revisar el plan de contingencia.",
    ]);
    expect(resumen.tareas[1].responsableMencionado).toBe("responsable de pagos");
  });

  it("conserva el responsable mencionado sin convertirlo en una persona", () => {
    // «dirección» o «equipo directivo» no son personas, y resolverlo por
    // cuenta propia sería inventar a quién se le piden cuentas.
    for (const tarea of resumen.tareas) {
      expect(tarea.responsableMencionado).not.toMatch(/^@/);
      expect(tarea.acciones.length).toBeGreaterThan(0);
    }
  });

  it("no se cae con un resumen vacío", () => {
    expect(analizarResumen("")).toEqual({ resumenGeneral: "", secciones: [], tareas: [] });
  });
});

describe("resumen desde el JSON del CLI", () => {
  it("encuentra la nota aunque el CLI imprima una cabecera antes", () => {
    const salida = 'Fetching notes...\n[{"data_id":"n_1","data_type":"auto_sum_note","data_content":"## Tema\\n\\nTexto."}]';
    const nota = resumenDelJson(salida);
    expect(nota).not.toBeNull();
    expect(nota!.dataId).toBe("n_1");
    expect(nota!.texto).toContain("## Tema");
  });

  it("acepta la forma con `note_list`", () => {
    const salida = '{"note_list":[{"data_id":"n_2","data_content":"Contenido."}]}';
    expect(resumenDelJson(salida)!.dataId).toBe("n_2");
  });

  it("salta las notas sin contenido en lugar de devolver una vacía", () => {
    const salida = '[{"data_id":"n_3","data_content":"   "},{"data_id":"n_4","data_content":"Real."}]';
    expect(resumenDelJson(salida)!.dataId).toBe("n_4");
  });

  it("devuelve null cuando no hay resumen, que no es lo mismo que uno vacío", () => {
    // La pantalla tiene que poder decir «PLAUD todavía no lo generó» en lugar
    // de mostrar un hueco como si el resumen existiera y estuviera en blanco.
    expect(resumenDelJson("")).toBeNull();
    expect(resumenDelJson("no hay json aquí")).toBeNull();
    expect(resumenDelJson("[]")).toBeNull();
    expect(resumenDelJson("{ roto")).toBeNull();
  });
});
