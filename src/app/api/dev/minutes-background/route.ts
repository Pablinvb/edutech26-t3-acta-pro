import { toErrorResponse } from "@/lib/api/http";
import { ApiError } from "@/lib/api/error";
import { ejecutorLocalHabilitado } from "@/lib/anthropic/jobs";
import { exigirEntornoSinDatosReales } from "@/lib/testing/guards";

import manejadorDeFondo from "../../../../../netlify/functions/minutes-background";

export const runtime = "nodejs";
// El mismo margen que la función de Netlify. Un trabajo que no quepa aquí
// tampoco cabría allí, y conviene que falle igual en los dos sitios.
export const maxDuration = 120;

/**
 * Ejecutor local de los trabajos de generación en segundo plano.
 *
 * ## Por qué existe
 *
 * El navegador despacha el trabajo contra `/.netlify/functions/minutes-background`,
 * y esa ruta **solo la sirve Netlify**. Con `next build && next start` —que es
 * como corre el recorrido completo de pruebas— devuelve 404, el despacho nunca
 * recibe su 202 y el trabajo se queda en cola para siempre. El recorrido
 * fallaba exactamente ahí.
 *
 * ## Se evaluaron dos caminos
 *
 * **Netlify Dev.** Levantar `netlify dev` serviría las funciones de verdad y
 * sería lo más parecido a producción. Se descartó por tres motivos: el CLI no
 * está instalado y añadirlo son cientos de megas de dependencia para una
 * herramienta que producción no necesita; mete un proxy y un empaquetador en el
 * camino de la prueba, de modo que un cambio del CLI pondría la prueba en rojo
 * por razones ajenas al producto; y haría falta ese CLI también en integración
 * continua.
 *
 * **Un ejecutor local.** Es lo que hay aquí, y la clave es que **no reimplementa
 * nada**: importa el mismo manejador por omisión que despliega Netlify y lo
 * invoca con una `Request` equivalente. La reserva del trabajo, la huella, los
 * reintentos, `claim_generation`, `finish_generation` y la máquina de estados
 * son los mismos objetos de código. Si el manejador se rompe, esto se rompe.
 *
 * Lo único que este camino no ejercita es el salto HTTP a Netlify, y eso no se
 * puede ejercitar sin Netlify.
 *
 * ## Por qué no es un agujero
 *
 * Tres cierres, y hacen falta los tres:
 *
 * 1. `ACTA_LOCAL_JOB_RUNNER` tiene que estar activada.
 * 2. El entorno no puede tener datos reales: base de Supabase local o modo
 *    demostración. Esto es lo que aguanta si la variable se colara en el
 *    despliegue, porque la base de producción no es local.
 * 3. La petición tiene que traer el mismo `X-Acta-Job` que exige la función de
 *    Netlify, que es un HMAC con la clave de servicio. Esa comprobación la hace
 *    el propio manejador, no esta ruta: no hay forma de saltársela por aquí.
 *
 * No se usa `NODE_ENV` para nada, y es a propósito: `next start` corre con
 * `NODE_ENV=production` igual que el despliegue, así que esa comprobación
 * cerraría la puerta justo donde hace falta abrirla.
 */
export async function POST(request: Request) {
  try {
    if (!ejecutorLocalHabilitado()) {
      throw new ApiError(404, "El ejecutor local de trabajos no está activado.");
    }
    exigirEntornoSinDatosReales("ejecutor local de trabajos");

    // El manejador lee el cuerpo y la cabecera por sí mismo, y comprueba el
    // token. Se le pasa la petición tal cual para no interponer nada.
    await manejadorDeFondo(request);

    // 202 como la función de Netlify, con una diferencia que conviene conocer:
    // la de Netlify contesta 202 y **luego** trabaja, porque es una función en
    // segundo plano; aquí se trabaja y después se contesta. Para quien llama da
    // igual —consulta el estado en `/api/minutes/generate/status` en los dos
    // casos— pero significa que esta respuesta puede tardar lo que tarde la
    // generación, y de ahí el `maxDuration` de arriba.
    return new Response(null, { status: 202 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
