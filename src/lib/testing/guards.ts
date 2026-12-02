import { ApiError } from "@/lib/api/error";
import { getEnv } from "@/lib/env";
import { isPreview } from "@/lib/preview-isolation.mjs";

/**
 * Las guardas que impiden que un atajo de pruebas funcione en producción.
 *
 * ## El problema que resuelven
 *
 * Para probar el recorrido completo sin gastar créditos hacen falta dos
 * atajos: un proveedor de actas simulado y un ejecutor local de los trabajos en
 * segundo plano. Los dos son, por definición, formas de que la aplicación haga
 * algo distinto de lo que haría en producción. Si alguno pudiera activarse en
 * el sitio desplegado, el resultado sería un acta inventada presentada como
 * generada por un modelo, o una vía de ejecutar trabajos ajena a la prevista.
 *
 * ## Por qué no basta con `NODE_ENV`
 *
 * Porque no distingue nada aquí: el recorrido de pruebas se ejecuta con
 * `next build && next start`, y `next start` corre con `NODE_ENV=production`
 * igual que el despliegue. Una guarda basada en eso cerraría la puerta
 * justamente donde hace falta abrirla, y habría que relajarla hasta dejarla sin
 * valor.
 *
 * ## La guarda que sí sirve: ¿a qué base apunta?
 *
 * Un atajo se permite solo cuando la aplicación **no puede tocar datos
 * reales**: o la base de Supabase es de esta máquina, o se está en modo
 * demostración, que usa un repositorio en memoria. También se admite un Preview con proyecto separado y sin claves de IA,
 * validado antes de resolver las integraciones.
 *
 * Esto es deliberadamente más fuerte que una bandera: si la variable de entorno
 * se colara en el despliegue —que es la forma realista de que esto falle—, la
 * guarda seguiría negándose, porque la base de producción no es local.
 */

const ANFITRIONES_LOCALES = ["127.0.0.1", "localhost", "::1", "0.0.0.0"];

/** ¿La base de datos configurada es de esta máquina? */
export function baseDeDatosLocal(): boolean {
  const url = getEnv().NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return false;
  try {
    return ANFITRIONES_LOCALES.includes(new URL(url).hostname);
  } catch {
    // Una URL ilegible no se interpreta como local: ante la duda, se cierra.
    return false;
  }
}

/**
 * ¿Se puede usar un atajo de pruebas en este entorno?
 *
 * Nótese que **no** mira ninguna bandera de activación: eso lo decide quien
 * llama. Esto solo responde si el entorno es uno donde un atajo no puede hacer
 * daño.
 */
export function entornoSinDatosReales(): boolean {
  const env = getEnv(); // También valida el host y las credenciales del Preview.
  return baseDeDatosLocal() || env.DEMO_MODE || isPreview(process.env);
}

/**
 * Exige que el entorno admita un atajo, o lanza diciendo cuál se intentó.
 *
 * El mensaje nombra el atajo a propósito: si esto salta en un despliegue, lo
 * primero que hay que saber es qué variable de entorno se colocó donde no
 * debía.
 */
export function exigirEntornoSinDatosReales(atajo: string): void {
  if (entornoSinDatosReales()) return;
  throw new ApiError(
    403,
    `El atajo de pruebas «${atajo}» no está disponible: la base de datos configurada no es local ` +
      "y no hay una previsualización aislada ni un modo demostración activo. Revise las " +
      "variables de entorno del sitio.",
  );
}
