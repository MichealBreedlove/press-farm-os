"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { feetText, sanitizeFieldLayout } from "@/lib/planting-calendar";
import type { FieldLayout } from "@/lib/planting-calendar";

type Draft = Record<number, { rows: string; rowFeet: string }>;

function toDraft(layout: FieldLayout): Draft {
  return Object.fromEntries(
    Object.entries(layout.quadrants).map(([q, v]) => [Number(q), { rows: String(v.rows), rowFeet: v.rowFeet === null ? "" : feetText(v.rowFeet) }]),
  );
}

/**
 * How many rows each quadrant has and how long a row is — what the Rows
 * view draws and what "20 of 25 ft" is measured against. One line when
 * closed; "Change" opens a small table. Saved to farm_settings
 * (`field_layout`, JSON).
 */
export function FieldLayoutSettings({ layout, onSaved }: { layout: FieldLayout; onSaved: (next: FieldLayout) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(layout));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quadrants = Object.keys(layout.quadrants).map(Number).sort((a, b) => a - b);

  async function save() {
    const next = sanitizeFieldLayout({ quadrants: draft });
    const complete = next && quadrants.every((q) => next.quadrants[q]);
    if (!next || !complete) {
      setError("Each quadrant needs a number of rows from 1 to 60.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { field_layout: JSON.stringify(next) } }),
      });
      const json = await res.json().catch(() => ({}));
      // A signed-out session answers 200 with the login page, not JSON.
      if (!res.ok || !json.success) throw new Error(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      onSaved(next);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the field layout.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <p className="print-hide text-[11px] text-farm-muted leading-relaxed px-1">
        Field:{" "}
        {quadrants
          .map((q) => {
            const v = layout.quadrants[q]!;
            return `Q${q} ${v.rows} rows${v.rowFeet ? ` × ${feetText(v.rowFeet)} ft` : ""}`;
          })
          .join(" · ")}
        .{" "}
        <button
          type="button"
          onClick={() => {
            setDraft(toDraft(layout));
            setOpen(true);
          }}
          className="text-farm-green hover:underline min-h-[32px] px-1"
        >
          Change
        </button>
      </p>
    );
  }

  const field = (q: number, key: "rows" | "rowFeet", label: string, step: number, max: number) => (
    <div>
      <label className="sr-only" htmlFor={`pc-layout-${key}-${q}`}>
        Quadrant {q} {label}
      </label>
      <input
        id={`pc-layout-${key}-${q}`}
        type="number"
        inputMode="decimal"
        min={step}
        max={max}
        step={step}
        value={draft[q]?.[key] ?? ""}
        onChange={(e) => setDraft((d) => ({ ...d, [q]: { ...(d[q] ?? { rows: "", rowFeet: "" }), [key]: e.target.value } }))}
        className="input-field"
      />
    </div>
  );

  return (
    <div className="print-hide rounded-xl border border-farm-dark/10 bg-white p-3 space-y-3">
      <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-2 items-center">
        <span />
        <span className="form-label !mb-0">Rows</span>
        <span className="form-label !mb-0">Row length (ft)</span>
        {quadrants.map((q) => (
          <div key={q} className="contents">
            <span className="text-sm font-medium text-farm-dark whitespace-nowrap">Quadrant {q}</span>
            {field(q, "rows", "rows", 1, 60)}
            {field(q, "rowFeet", "row length in feet", 0.5, 500)}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-farm-muted leading-snug">
        A row planted beyond the count still shows. Leave a length empty if it has not been measured; that quadrant then
        counts whole rows instead of feet.
      </p>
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
