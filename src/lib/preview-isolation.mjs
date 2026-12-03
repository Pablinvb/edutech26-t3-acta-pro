export function isPreview(env) {
  return Boolean(env.ACTA_PREVIEW_SUPABASE_REF) || ["deploy-preview", "branch-deploy"].includes(env.CONTEXT);
}

export function validatePreview(env) {
  if (!isPreview(env)) return;
  const productionHost = "lmscltbyehofrwtddbfn.supabase.co";
  const ref = env.ACTA_PREVIEW_SUPABASE_REF;
  if (!/^[a-z0-9]{20}$/.test(ref ?? "") || ref + ".supabase.co" === productionHost ||
      env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== "https://" + ref + ".supabase.co") {
    throw new Error("Configura un proyecto Supabase exclusivo para el Deploy Preview.");
  }
  const keys = ["ANTHROPIC_API_KEY", "DEEPGRAM_API_KEY", "RESEND_API_KEY", "GOOGLE_CLIENT_SECRET", "RUNACHAY_API_KEY", "ACTA_PLAUD_BRIDGE_KEY"];
  // Se **nombran** las claves que sobran. Un aviso que solo dice que hay
  // credenciales obliga a adivinar cuál, y adivinar sobre una lista de seis
  // en un entorno que no se puede inspeccionar es trabajo perdido.
  const presentes = keys.filter((key) => env[key]?.trim());
  if (presentes.length) {
    throw new Error(
      "El Deploy Preview contiene credenciales de integraciones externas: " +
        presentes.join(", ") +
        ". Retírelas del contexto de previsualización en el panel de Netlify.",
    );
  }
  if (env.ACTA_MINUTES_PROVIDER !== "simulado" || env.DEMO_MODE !== "false" ||
      !env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SERVICE_ROLE_KEY ||
      env.ACTA_PLAUD_CATALOGUE === "true") throw new Error("Revisa las variables aisladas del Deploy Preview.");
}
