/**
 * Aislamiento del Deploy Preview.
 *
 * ## Qué protege y por qué así
 *
 * Una previsualización que apunte a la base de producción escribiría en
 * expedientes reales, y una que lleve las claves de Anthropic o Deepgram
 * gastaría crédito de verdad cada vez que alguien pruebe algo. Esto lo impide
 * **antes de construir** y otra vez **al arrancar**, porque una comprobación
 * que solo corre en la construcción no protege un despliegue ya publicado.
 *
 * ## Por qué las claves se declaran, no se omiten
 *
 * Esta es la parte que costó descubrir. En un sitio de Netlify con un solo
 * conjunto de variables, **quitar una clave del contexto `deploy-preview` no
 * basta**: Netlify sigue entregando el valor de producción en ejecución para lo
 * que el contexto no define. Se comprobó con la previsualización publicada, que
 * recibía `ANTHROPIC_API_KEY` de producción aunque no tuviera valor propio. Y
 * Netlify **ignora** una cadena vacía, así que tampoco se puede anular así.
 *
 * De modo que el objetivo real no es «sin valor», que no es alcanzable, sino
 * **sin credencial real**. Cada clave de integración tiene que valer
 * exactamente `sin-credencial-en-preview` en el contexto de previsualización.
 * Eso es verificable, deja la intención escrita en el panel de Netlify, y hace
 * imposible que la clave de producción llegue sin que nadie se dé cuenta.
 */

/** El valor que una clave de integración debe tener en una previsualización. */
export const SIN_CREDENCIAL = "sin-credencial-en-preview";

/**
 * Si una credencial está **declarada ausente**.
 *
 * El centinela no es una credencial: significa «aquí no hay ninguna». Tratarlo
 * como configurada haría que la pantalla ofreciera transcripción o correo que
 * fallarían con un error de autenticación, y eso se confunde con un defecto
 * del producto.
 */
export function credencialAusente(valor) {
  const texto = valor?.trim();
  return !texto || texto === SIN_CREDENCIAL;
}

/** Las claves que nunca deben llevar su valor real a una previsualización. */
const CLAVES_DE_INTEGRACION = [
  "ANTHROPIC_API_KEY",
  "DEEPGRAM_API_KEY",
  "RESEND_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "RUNACHAY_API_KEY",
  "ACTA_PLAUD_BRIDGE_KEY",
];

export function isPreview(env) {
  return (
    Boolean(env.ACTA_PREVIEW_SUPABASE_REF) ||
    ["deploy-preview", "branch-deploy"].includes(env.CONTEXT)
  );
}

export function validatePreview(env) {
  if (!isPreview(env)) return;

  const productionHost = "lmscltbyehofrwtddbfn.supabase.co";
  const ref = env.ACTA_PREVIEW_SUPABASE_REF;
  if (
    !/^[a-z0-9]{20}$/.test(ref ?? "") ||
    ref + ".supabase.co" === productionHost ||
    env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== "https://" + ref + ".supabase.co"
  ) {
    throw new Error("Configura un proyecto Supabase exclusivo para el Deploy Preview.");
  }

  /*
    Una clave de integración vale si no llega, o si llega declarada como
    ausente con el centinela. Cualquier otro valor es una credencial real que
    no debería estar aquí, y **se nombra**: un aviso que solo dice que hay
    credenciales obliga a adivinar sobre una lista de seis en un entorno que no
    se puede inspeccionar desde fuera.
  */
  const reales = CLAVES_DE_INTEGRACION.filter((clave) => {
    const valor = env[clave]?.trim();
    return valor && valor !== SIN_CREDENCIAL;
  });
  if (reales.length) {
    throw new Error(
      "El Deploy Preview recibiría credenciales reales: " +
        reales.join(", ") +
        ". Déles el valor «" +
        SIN_CREDENCIAL +
        "» en el contexto de previsualización: quitarlas no basta, porque Netlify entrega el valor de producción para lo que el contexto no define.",
    );
  }

  if (
    env.ACTA_MINUTES_PROVIDER !== "simulado" ||
    env.DEMO_MODE !== "false" ||
    !env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    env.ACTA_PLAUD_CATALOGUE === "true"
  ) {
    throw new Error("Revisa las variables aisladas del Deploy Preview.");
  }
}
