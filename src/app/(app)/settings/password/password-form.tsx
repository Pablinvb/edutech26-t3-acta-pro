"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardBody } from "@/components/ui/card";

export function PasswordForm() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("next"));
    const current = String(data.get("current"));
    if (password !== data.get("confirm")) return setMessage("Las contraseñas nuevas deben coincidir.");
    if (password === current || new TextEncoder().encode(password).length > 72) return setMessage("Elige una contraseña distinta, de hasta 72 bytes.");
    setBusy(true);
    try {
      const client = createSupabaseBrowserClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user?.email) throw new Error("Vuelve a iniciar sesión.");
      const isolated = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "acta-password-check" },
      });
      const check = await isolated.auth.signInWithPassword({ email: user.email, password: current });
      if (check.error || check.data.user?.id !== user.id) throw new Error("No se pudo verificar la contraseña actual.");
      try {
        const result = await isolated.auth.updateUser({ password, current_password: current });
        if (result.error) throw new Error("Supabase rechazó el cambio. Revisa la contraseña e inténtalo de nuevo.");
      } finally {
        await isolated.auth.signOut({ scope: "local" });
      }
      form.reset();
      setMessage("Contraseña actualizada. Utiliza la nueva contraseña en tu próximo inicio de sesión.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo cambiar la contraseña."); }
    finally { setBusy(false); }
  }
  return <Card><CardHeader><CardTitle>Cambiar contraseña</CardTitle></CardHeader><CardBody>
    <form onSubmit={submit} className="space-y-4">
      {([["current", "Contraseña actual"], ["next", "Nueva contraseña"], ["confirm", "Confirmar nueva contraseña"]] as const).map(([id,label]) =>
        <label key={id} className="block">{label}<input className="block w-full rounded-card border border-line p-2" name={id}
          type="password" required minLength={id === "current" ? 1 : 6} autoComplete={id === "current" ? "current-password" : "new-password"} /></label>)}
      <Button disabled={busy}>{busy ? "Guardando…" : "Cambiar contraseña"}</Button>
      <p role="status">{message}</p>
    </form>
  </CardBody></Card>;
}
