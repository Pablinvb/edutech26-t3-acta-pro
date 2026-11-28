"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function ReopenMinutesButton({ minutesId }: { minutesId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  async function reopen() {
    if (!window.confirm("¿Reabrir este acta para corregir sugerencias y datos? La aprobación anterior quedará anulada y tendrá que aprobarla nuevamente. No se puede reabrir si está firmada.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/minutes/" + minutesId + "/reopen", { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "No se pudo reabrir el acta.");
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo reabrir."); }
    finally { setBusy(false); }
  }
  return <div className="mt-3 space-y-2">
    <button type="button" onClick={() => void reopen()} disabled={busy}
      className="rounded-xl border border-review-500 px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-raised disabled:opacity-50">
      {busy ? "Reabriendo…" : "Reabrir para corregir"}
    </button>
    {error ? <p role="alert" className="text-sm text-danger-400">{error}</p> : null}
  </div>;
}
