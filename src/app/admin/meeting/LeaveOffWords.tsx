"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/** The words for crops kept off the farm map and planting calendar printouts. */
export function LeaveOffWords({ initial }: { initial: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { print_leave_off: value.trim() } }),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      setSaved(value);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the list.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <label className="form-label" htmlFor="leave-off">Leave these crops off</label>
      <textarea id="leave-off" rows={2} value={value} onChange={(e) => setValue(e.target.value)} className="input-field" />
      <p className="text-xs text-farm-muted">
        Separate words with commas. A minus keeps one in: “tomato, -cherry” leaves off every tomato but cherry. A planting whose crop or variety has one of them reads “Not listed” on the farm map, and is not in the table printed from the Planting Calendar page. The planting calendar here always shows everything. The site itself still shows everything to you.
      </p>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      <button type="button" onClick={save} disabled={busy || value === saved} className="btn-primary inline-flex items-center gap-2 disabled:opacity-50">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        Save
      </button>
    </div>
  );
}
