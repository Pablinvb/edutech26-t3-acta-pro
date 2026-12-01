import { describe, expect, it } from "vitest";

import { estadoInicial, procesarTeclas } from "../../scripts/entrada-oculta.mjs";

/**
 * Pruebas de la captura oculta de contraseña.
 *
 * Existen por un fallo concreto y costoso: la primera versión silenciaba el
 * eco de `readline` sobrescribiendo su `_writeToOutput`, y en modo terminal
 * `readline` interpreta secuencias de control. El resultado fue que una
 * contraseña **correcta** se rechazaba como incorrecta, y el aborto de libuv
 * al salir tapaba el motivo.
 *
 * De ahí que lo que se prueba aquí no sea «que lee»: es que lo capturado es
 * **exactamente** lo tecleado, carácter por carácter, y que nada que no se
 * haya teclado acaba dentro.
 */
describe("procesarTeclas", () => {
  const escribir = (teclas: string[]) => {
    let estado = estadoInicial();
    for (const tecla of teclas) {
      estado = procesarTeclas(estado, tecla);
      if (estado.fin) break;
    }
    return estado;
  };

  it("compone lo tecleado sin alterarlo", () => {
    const resultado = escribir(["Clave", "Segura", "123", "\r"]);
    expect(resultado.acumulado).toBe("ClaveSegura123");
    expect(resultado.fin).toBe(true);
    expect(resultado.cancelado).toBe(false);
  });

  it("acepta una contraseña que llega carácter a carácter, como la teclea una persona", () => {
    const esperada = "P4ss-w0rd!";
    const teclas = [...esperada, "\r"];
    expect(escribir(teclas).acumulado).toBe(esperada);
  });

  it("conserva tildes, eñes y símbolos", () => {
    const esperada = "Contraseña-Ñandú-áéíóü-¡!¿?@#$%&";
    expect(escribir([esperada, "\n"]).acumulado).toBe(esperada);
  });

  it("descarta las secuencias de flechas en lugar de meterlas en la contraseña", () => {
    // Esto es exactamente lo que corrompía la captura: el terminal manda
    // `ESC [ A` al pulsar una flecha, y esos bytes acababan dentro.
    const resultado = escribir(["abc", "\u001b[A", "\u001b[B", "def", "\r"]);
    expect(resultado.acumulado).toBe("abcdef");
    expect(resultado.acumulado).not.toContain("\u001b");
  });

  it("descarta tabulador y otros controles", () => {
    expect(escribir(["ab", "\t", "cd", "\u0000", "\u001f", "ef", "\r"]).acumulado).toBe("abcdef");
  });

  it("borra con retroceso y con suprimir, en sus dos códigos", () => {
    expect(escribir(["abcd", "\u0008", "\r"]).acumulado).toBe("abc");
    expect(escribir(["abcd", "\u007f", "\u007f", "\r"]).acumulado).toBe("ab");
  });

  it("al borrar no parte un par subrogado por la mitad", () => {
    // Un emoji son dos unidades UTF-16. Recortar por unidades dejaría media
    // pareja y una cadena inválida, que el servidor rechazaría sin explicar
    // por qué.
    const resultado = escribir(["clave🔑", "\u0008", "\r"]);
    expect(resultado.acumulado).toBe("clave");
    expect([...resultado.acumulado]).toHaveLength(5);
  });

  it("no deja borrar por debajo de la cadena vacía", () => {
    expect(escribir(["\u0008", "\u0008", "x", "\r"]).acumulado).toBe("x");
  });

  it("termina con CR y con LF", () => {
    expect(escribir(["hola", "\r"]).fin).toBe(true);
    expect(escribir(["hola", "\n"]).fin).toBe(true);
  });

  it("corta en el Intro y no se queda con lo que venga detrás", () => {
    // Un pegado puede traer la línea siguiente en el mismo trozo. Lo que va
    // después del Intro no es parte de la contraseña.
    const resultado = procesarTeclas(estadoInicial(), "secreta\rbasura-posterior");
    expect(resultado.acumulado).toBe("secreta");
    expect(resultado.fin).toBe(true);
  });

  it("descarta una secuencia de escape partida entre dos lecturas", () => {
    // El terminal entrega lo que tiene cuando lo tiene: el `ESC` puede llegar
    // en un trozo y el `[A` en el siguiente. Sin llevar la cuenta del estado,
    // el `[A` se colaba como texto.
    let estado = procesarTeclas(estadoInicial(), "clave\u001b");
    estado = procesarTeclas(estado, "[A");
    estado = procesarTeclas(estado, "final\r");
    expect(estado.acumulado).toBe("clavefinal");
  });

  it("descarta secuencias CSI con parámetros, como las de inicio y fin", () => {
    // `ESC [ 1 ; 5 C` es Ctrl+flecha derecha. Los parámetros van antes del
    // byte final y también hay que tragárselos.
    const resultado = escribir(["ab", "\u001b[1;5C", "\u001b[3~", "cd", "\r"]);
    expect(resultado.acumulado).toBe("abcd");
  });

  it("descarta las secuencias de dos caracteres sin byte final", () => {
    // `ESC O P` es F1 en algunos terminales; `ESC b` es una palabra atrás.
    expect(escribir(["ab", "\u001bb", "cd", "\r"]).acumulado).toBe("abcd");
    expect(escribir(["ab", "\u001bOP", "cd", "\r"]).acumulado).toBe("abcd");
  });

  it("un corchete tecleado de verdad sí entra en la contraseña", () => {
    // El descarte no debe pasarse de celoso: `[` y `A` sueltos son caracteres
    // legítimos de una contraseña.
    expect(escribir(["cla[ve]A", "\r"]).acumulado).toBe("cla[ve]A");
  });

  it("señala la cancelación con Ctrl-C en lugar de devolver lo escrito", () => {
    const resultado = escribir(["abc", "\u0003"]);
    expect(resultado.cancelado).toBe(true);
    expect(resultado.fin).toBe(true);
  });

  it("una contraseña con espacios se conserva tal cual", () => {
    expect(escribir(["dos palabras aqui", "\r"]).acumulado).toBe("dos palabras aqui");
  });
});
