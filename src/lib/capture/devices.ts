import { plaudEstaConfigurado } from "@/lib/plaud/client";

/**
 * Qué dispositivo se puede vincular, y qué hace falta para poder afirmarlo.
 *
 * Este módulo existe para que **ningún otro sitio pueda dar por conectado un
 * dispositivo que nadie comprobó**. Es la única puerta: las rutas de captura
 * preguntan aquí antes de dejar pasar una sesión al estado `connected`.
 *
 * La regla es incómoda a propósito: mientras falte una pieza, la respuesta es
 * «no» con el motivo exacto. No hay modo permisivo, ni variable de entorno que
 * lo relaje, ni atajo para la demostración. Una pantalla que diga «dispositivo
 * conectado» cuando no hay dispositivo es peor que una que diga que no puede
 * saberlo.
 */

/**
 * Prefijos de número de serie que la documentación del Device SDK enumera como
 * soportados. Son exactamente dos, y están aquí copiados de la documentación,
 * no deducidos.
 *
 * Consultado el 2026-11-27 en `dev.plaud.ai/device-sdk`.
 */
export const PREFIJOS_DOCUMENTADOS: Record<string, string> = {
  "881": "Plaud NotePro",
  "882": "Plaud NotePin S",
};

/**
 * El dispositivo que tenemos a mano empieza por `880`, que **no aparece en esa
 * tabla**. No está declarado incompatible: está sin documentar, que no es lo
 * mismo y tampoco es mejor. Mientras PLAUD no lo confirme, aquí no se puede
 * decir que sí.
 */
export const PREFIJO_SIN_DOCUMENTAR = "880";

export type MotivoRechazo =
  | "sin-credenciales"
  | "prefijo-invalido"
  | "prefijo-sin-documentar"
  | "prefijo-desconocido";

export interface DispositivoAutorizado {
  autorizado: true;
  /** Modelo según la documentación, no según lo que diga el cliente. */
  modelo: string;
}

export interface DispositivoRechazado {
  autorizado: false;
  motivo: MotivoRechazo;
  /** Explicación para enseñar en pantalla, en palabras de la persona. */
  detalle: string;
}

export type ResultadoAutorizacion = DispositivoAutorizado | DispositivoRechazado;

/**
 * ¿Se puede vincular este dispositivo?
 *
 * Recibe **solo el prefijo** del número de serie, nunca el número completo: el
 * completo identifica un aparato concreto y no hace falta para decidir esto.
 * Quien llame debe recortarlo antes, y el formato se comprueba aquí para que un
 * cliente no cuele el número entero por descuido.
 */
export function autorizarDispositivo(prefijoSerie: string): ResultadoAutorizacion {
  if (!/^\d{3}$/.test(prefijoSerie)) {
    return {
      autorizado: false,
      motivo: "prefijo-invalido",
      detalle:
        "Se esperan los tres primeros dígitos del número de serie, no el número completo.",
    };
  }

  // El orden importa. Se comprueba el modelo **antes** que las credenciales
  // porque es el bloqueo que las credenciales no resuelven: conseguir acceso de
  // socio no convierte en compatible un aparato que no lo sea.
  if (prefijoSerie === PREFIJO_SIN_DOCUMENTAR) {
    return {
      autorizado: false,
      motivo: "prefijo-sin-documentar",
      detalle:
        `El prefijo ${PREFIJO_SIN_DOCUMENTAR} no aparece en la tabla de modelos soportados ` +
        "de PLAUD, que solo enumera 881 y 882. Hay que preguntárselo a PLAUD Developer " +
        "antes de dar por hecho que el SDK lo reconoce.",
    };
  }

  const modelo = PREFIJOS_DOCUMENTADOS[prefijoSerie];
  if (!modelo) {
    return {
      autorizado: false,
      motivo: "prefijo-desconocido",
      detalle: `El prefijo ${prefijoSerie} no corresponde a ningún modelo documentado.`,
    };
  }

  if (!plaudEstaConfigurado()) {
    return {
      autorizado: false,
      motivo: "sin-credenciales",
      detalle:
        "Faltan las credenciales de socio de PLAUD. Sin ellas no hay forma de comprobar " +
        "el dispositivo contra la plataforma, y vincularlo sería una suposición.",
    };
  }

  return { autorizado: true, modelo };
}

/**
 * Resumen para la interfaz: qué se sabe hoy de la vinculación, sin pedir nada.
 *
 * Lo usa la pantalla de grabación para explicar por qué los botones físicos
 * están deshabilitados, en lugar de dejarlos grises sin motivo.
 */
export function estadoDeVinculacion(): {
  puedeVincular: boolean;
  credenciales: boolean;
  modelosDocumentados: string[];
  detalle: string;
} {
  const credenciales = plaudEstaConfigurado();
  return {
    // Sigue siendo `false` incluso con credenciales: falta ACTA PRO Connect,
    // que es quien habla por Bluetooth con el aparato. El servidor nunca ve el
    // dispositivo por sí mismo.
    puedeVincular: false,
    credenciales,
    modelosDocumentados: Object.values(PREFIJOS_DOCUMENTADOS),
    detalle: credenciales
      ? "Hay credenciales de PLAUD, pero falta la aplicación ACTA PRO Connect y confirmar que el dispositivo es compatible."
      : "Faltan las credenciales de PLAUD, la aplicación ACTA PRO Connect y confirmar que el dispositivo es compatible.",
  };
}
