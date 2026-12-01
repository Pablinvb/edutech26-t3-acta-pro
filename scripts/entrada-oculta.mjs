/**
 * Lectura de una línea por el terminal **sin eco en pantalla**.
 *
 * ## Por qué esto no usa `readline`
 *
 * El primer intento silenciaba el eco de `readline` sobrescribiendo su
 * `_writeToOutput`. Es un truco difundido y **no es fiable**: ese método es
 * interno, y en modo terminal `readline` también interpreta secuencias de
 * control, de modo que lo que acaba en la cadena no siempre es lo que se
 * teclea. El síntoma observado fue el peor posible: una contraseña correcta
 * rechazada como incorrecta.
 *
 * Aquí la entrada se lee en modo crudo y la cadena se compone carácter a
 * carácter. La decisión de qué hacer con cada tecla vive en `procesarTeclas`,
 * que es una función pura y por tanto **se puede probar** sin un terminal.
 * Esa es la razón de separarla: el defecto anterior era invisible a las
 * pruebas porque estaba enredado con la entrada estándar.
 */

/** Intro, en sus dos formas. */
const FIN = new Set(["\r", "\n"]);
/** Ctrl-C. */
const CANCELA = "\u0003";
/** Retroceso y Supr, que los terminales mandan de las dos maneras. */
const BORRA = new Set(["\u0008", "\u007f"]);

/** Comienzo de una secuencia de escape. */
const ESCAPE = "\u001b";

/**
 * Las tres situaciones en que puede estar la lectura.
 *
 * Hay que llevar esta cuenta porque una secuencia de escape **puede partirse
 * entre dos trozos**: el terminal entrega lo que tiene cuando lo tiene, y el
 * `ESC` puede llegar en una lectura y el `[A` en la siguiente.
 */
export const NORMAL = 0;
/** Acaba de llegar un `ESC` y falta saber de qué secuencia se trata. */
export const TRAS_ESCAPE = 1;
/** Dentro de una secuencia CSI (`ESC [` …), hasta su byte final. */
export const EN_SECUENCIA = 2;

/**
 * El estado inicial de una lectura.
 *
 * Lleva ya `fin` y `cancelado` para que el tipo sea el mismo que devuelve
 * `procesarTeclas`: así quien acumule el estado en una variable no necesita
 * anotar nada, y el compilador no se queja al reasignarla.
 *
 * @returns {{acumulado: string, modo: number, fin: boolean, cancelado: boolean}}
 */
export function estadoInicial() {
  return { acumulado: "", modo: NORMAL, fin: false, cancelado: false };
}

/**
 * Aplica un trozo de entrada cruda al estado de la lectura.
 *
 * Dos cuidados que la primera versión no tenía, y que son justo los que
 * corrompían la contraseña:
 *
 * 1. **Se consume la secuencia de escape completa.** Descartar solo el `ESC`
 *    dejaba el resto —`[A` de la flecha arriba, por ejemplo— como caracteres
 *    normales, de modo que el servidor recibía letras que nadie tecleó.
 * 2. **Se recorre por puntos de código**, no por unidades UTF-16, para que una
 *    eñe, una tilde o un emoji cuenten como un carácter y el retroceso no
 *    parta un par subrogado por la mitad.
 *
 * @param {{acumulado: string, modo: number} | string} estado estado previo; se
 *   admite una cadena suelta como atajo para una lectura que empieza.
 * @param {string} trozo lo que acaba de llegar
 * @returns {{acumulado: string, modo: number, fin: boolean, cancelado: boolean}}
 */
export function procesarTeclas(estado, trozo) {
  const previo = typeof estado === "string" ? { acumulado: estado, modo: NORMAL } : estado;
  let texto = previo.acumulado;
  let modo = previo.modo ?? NORMAL;

  for (const caracter of trozo) {
    if (modo === TRAS_ESCAPE) {
      // `ESC [` y `ESC O` abren una secuencia con byte final; cualquier otra
      // cosa es una secuencia de dos caracteres que termina aquí.
      modo = caracter === "[" || caracter === "O" ? EN_SECUENCIA : NORMAL;
      continue;
    }

    if (modo === EN_SECUENCIA) {
      // El byte final de una secuencia CSI está en el rango 0x40–0x7E. Lo que
      // va antes son parámetros e intermedios, y todo se descarta.
      const punto = caracter.codePointAt(0);
      if (punto >= 0x40 && punto <= 0x7e) modo = NORMAL;
      continue;
    }

    if (FIN.has(caracter)) return { acumulado: texto, modo: NORMAL, fin: true, cancelado: false };
    if (caracter === CANCELA) return { acumulado: texto, modo: NORMAL, fin: true, cancelado: true };
    if (caracter === ESCAPE) {
      modo = TRAS_ESCAPE;
      continue;
    }
    if (BORRA.has(caracter)) {
      texto = [...texto].slice(0, -1).join("");
      continue;
    }
    // Cualquier otro carácter de control se descarta en lugar de colarse
    // dentro de la contraseña.
    if (caracter < " ") continue;
    texto += caracter;
  }

  return { acumulado: texto, modo, fin: false, cancelado: false };
}

/**
 * Lee una línea oculta del terminal.
 *
 * @param {string[]} lineas el indicador, en líneas **terminadas**: un `write`
 *   sin salto se queda en el búfer de quien lea el terminal desde fuera, y
 *   entonces parece que el proceso está colgado cuando está esperando.
 * @param {{ entrada?: NodeJS.ReadStream, salida?: NodeJS.WriteStream }} [io]
 * @returns {Promise<string>}
 */
export function leerOculto(lineas, io = {}) {
  const entrada = io.entrada ?? process.stdin;
  const salida = io.salida ?? process.stdout;

  if (!entrada.isTTY) {
    return Promise.reject(
      new Error(
        "La entrada no es un terminal, así que no se puede teclear a ciegas.\n" +
          "  Para una ejecución desatendida use un token en lugar de una contraseña.",
      ),
    );
  }

  for (const linea of lineas) salida.write(linea + "\n");

  const modoPrevio = entrada.isRaw === true;

  return new Promise((resolve, reject) => {
    // El estado se conserva entre trozos: una secuencia de escape puede
    // partirse entre dos lecturas del terminal.
    let estado = estadoInicial();

    const cerrar = () => {
      entrada.removeListener("data", alLlegar);
      try { entrada.setRawMode(modoPrevio); } catch { /* ya cerrado */ }
      entrada.pause();
      salida.write("\n");
    };

    const alLlegar = (trozo) => {
      estado = procesarTeclas(estado, String(trozo));
      if (!estado.fin) return;
      cerrar();
      if (estado.cancelado) reject(new Error("Entrada cancelada."));
      else if (!estado.acumulado) reject(new Error("No se introdujo ningún valor."));
      else resolve(estado.acumulado);
    };

    entrada.setEncoding("utf8");
    try {
      entrada.setRawMode(true);
    } catch (fallo) {
      reject(new Error("No se pudo poner el terminal en modo oculto: " + fallo.message));
      return;
    }
    entrada.resume();
    entrada.on("data", alLlegar);
  });
}
