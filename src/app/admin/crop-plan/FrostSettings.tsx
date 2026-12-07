"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { isMonthDay } from "@/lib/planting-calendar";
import type { FrostDates } from "@/lib/planting-calendar";
import { monthDay } from "./format";

/** Any non-leap year: only the month and day are kept. */
const ANY_YEAR = "2023";

/**
 * The first and last frost dates behind the pale band on the timelines.
 * Collapsed to one line; "Change" opens two date boxes. The year in the
 * boxes is ignored — only the month and day are saved (farm_settings
 * `frost_first` / `frost_last`, written MM-DD).
 */
export function FrostSettings({ frost, onSaved }: { frost: FrostDates; onSaved: (next: FrostDates) => void }) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(frost.first);
  const [last, setLast] = useState(frost.last);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!isMonthDay(first) || !isMonthDay(last)) {
      setError("Pick both dates.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { frost_first: first, frost_last: last } }),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      onSaved({ first, last });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the frost dates.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <p className="print-hide text-[11px] text-farm-muted leading-relaxed px-1">
        Frost band: first frost {monthDay(`${ANY_YEAR}-${frost.first}`)}, last frost {monthDay(`${ANY_YEAR}-${frost.last}`)}.{" "}
        <button
          type="button"
          onClick={() => {
            setFirst(frost.first);
            setLast(frost.last);
            setOpen(true);
          }}
          className="text-farm-green hover:underline min-h-[32px] px-1"
        >
          Change
        </button>
      </p>
    );
  }

  return (
    <div className="print-hide rounded-xl border border-farm-dark/10 bg-white p-3 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="form-label" htmlFor="pc-frost-first">First frost (fall)</label>
          <input
            id="pc-frost-first"
            type="date"
            value={`${ANY_YEAR}-${first}`}
            onChange={(e) => setFirst(e.target.value.slice(5))}
            className="input-field"
          />
        </div>
        <div>
          <label className="form-label" htmlFor="pc-frost-last">Last frost (spring)</label>
          <input
            id="pc-frost-last"
            type="date"
            value={`${ANY_YEAR}-${last}`}
            onChange={(e) => setLast(e.target.value.slice(5))}
            className="input-field"
          />
        </div>
      </div>
      <p className="text-[11px] text-farm-muted leading-snug">Only the month and day are kept; the year in the boxes is ignored.</p>
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost min-h-[44px]">
          Cancel
        </button>
        <button type="button" onClick={save} disabled={busy} className="btn-primary inline-flex items-center gap-2">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Save
        </button>
      </div>
    </div>
  );
}
