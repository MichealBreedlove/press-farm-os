"use client";
import { useState, useTransition } from "react";
import { BOX_STATUS_LABELS, boxDatesProblem, type BoxPlantingStatus } from "@/lib/planter-beds/calendar";
import { todayPacific } from "@/lib/utils";
import {
  LIFECYCLE_LABELS,
  LIFECYCLE_HINTS,
  MONTH_ABBR,
  valueBasisFor,
  type PlantingLifecycle,
} from "@/lib/production-value/constants";

export type Planting = {
  id?: string;
  box_id?: string;
  item_id?: string | null;
  name?: string;
  lifecycle?: PlantingLifecycle;
  sow_date?: string | null;
  planted_date?: string;
  harvest_start?: string | null;
  harvest_end?: string | null;
  end_date?: string | null;
  value_amount?: number;
  seasonal_months?: number[];
  status?: string;
  notes?: string | null;
};

type Props = {
  boxId: string;
  items: Array<{ id: string; name: string }>;
  initial?: Planting;
  /** On the calendar the box can be changed; on a box's own page it is that box. */
  boxes?: Array<{ id: string; name: string }>;
  onDone: (saved: Record<string, unknown>) => void;
  onCancel: () => void;
};

export function PlantingForm({ boxId, items, boxes, initial, onDone, onCancel }: Props) {
  const isEdit = !!initial?.id;
  const [isPending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    box_id: boxId,
    sow_date: initial?.sow_date ?? "",
    harvest_start: initial?.harvest_start ?? "",
    harvest_end: initial?.harvest_end ?? "",
    name: initial?.name ?? "",
    item_id: initial?.item_id ?? "",
    lifecycle: (initial?.lifecycle ?? "annual") as PlantingLifecycle,
    planted_date: initial?.planted_date ?? todayPacific(),
    end_date: initial?.end_date ?? "",
    value_amount: initial?.value_amount ?? 0,
    seasonal_months: initial?.seasonal_months ?? [],
    status: initial?.status ?? "active",
    notes: initial?.notes ?? "",
  });

  function update<K extends keyof typeof form>(key: K, val: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  const isAnnual = form.lifecycle === "annual";
  const isDormant = form.lifecycle === "perennial_dormant";
  const basis = valueBasisFor(form.lifecycle);

  function toggleMonth(m: number) {
    update(
      "seasonal_months",
      form.seasonal_months.includes(m)
        ? form.seasonal_months.filter((x) => x !== m)
        : [...form.seasonal_months, m].sort((a, b) => a - b),
    );
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = boxDatesProblem(form);
    setError(problem);
    if (problem) return;
    start(async () => {
      const payload = {
        box_id: form.box_id,
        sow_date: form.sow_date || null,
        harvest_start: form.harvest_start || null,
        harvest_end: form.harvest_end || null,
        item_id: form.item_id || null,
        name: form.name,
        lifecycle: form.lifecycle,
        planted_date: form.planted_date,
        end_date: isAnnual ? form.end_date : form.end_date || null,
        value_amount: Number(form.value_amount),
        seasonal_months: isDormant ? form.seasonal_months : [],
        status: form.status,
        notes: form.notes,
      };
      const url = isEdit
        ? `/api/planter-boxes/plantings/${initial!.id}`
        : "/api/planter-boxes/plantings";
      try {
        const res = await fetch(url, {
          method: isEdit ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => ({}));
        // A signed-out session answers 200 with the login page, not JSON.
        if (res.ok && json.planting?.id) onDone(json.planting);
        else setError(json.error ?? "That didn't save. Sign in again if this keeps happening.");
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-farm-dark/15 p-4 bg-farm-cream/30">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm">Plant name</span>
          <input className="input-field" value={form.name} required
            onChange={(e) => update("name", e.target.value)} placeholder="Rosemary" />
        </label>
        <label className="block">
          <span className="block text-sm">Linked catalog item (optional)</span>
          <select className="input-field" value={form.item_id ?? ""}
            onChange={(e) => update("item_id", e.target.value)}>
            <option value="">— none —</option>
            {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {boxes && (
          <label className="block">
            <span className="block text-sm">Box</span>
            <select className="input-field" value={form.box_id} onChange={(e) => update("box_id", e.target.value)}>
              {boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className="block text-sm">Status</span>
          <select className="input-field" value={form.status} onChange={(e) => update("status", e.target.value)}>
            {(Object.keys(BOX_STATUS_LABELS) as BoxPlantingStatus[]).map((s) => <option key={s} value={s}>{BOX_STATUS_LABELS[s]}</option>)}
          </select>
        </label>
      </div>

      <label className="block">
        <span className="block text-sm">Lifecycle</span>
        <select className="input-field" value={form.lifecycle}
          onChange={(e) => update("lifecycle", e.target.value as PlantingLifecycle)}>
          {(Object.keys(LIFECYCLE_LABELS) as PlantingLifecycle[]).map((k) => (
            <option key={k} value={k}>{LIFECYCLE_LABELS[k]}</option>
          ))}
        </select>
        <p className="text-xs text-farm-muted mt-1">{LIFECYCLE_HINTS[form.lifecycle]}</p>
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-sm">Sown in trays (optional)</span>
          <input type="date" className="input-field" value={form.sow_date}
            onChange={(e) => update("sow_date", e.target.value)} />
        </label>
        <label className="block">
          <span className="block text-sm">Goes into the box</span>
          <input type="date" className="input-field" value={form.planted_date} required
            onChange={(e) => update("planted_date", e.target.value)} />
        </label>
        <label className="block">
          <span className="block text-sm">First pick (optional)</span>
          <input type="date" className="input-field" value={form.harvest_start}
            onChange={(e) => update("harvest_start", e.target.value)} />
        </label>
        <label className="block">
          <span className="block text-sm">Last pick (optional)</span>
          <input type="date" className="input-field" value={form.harvest_end}
            onChange={(e) => update("harvest_end", e.target.value)} />
        </label>
        <label className="block">
          <span className="block text-sm">
            {isAnnual ? "Out of the box (required)" : "Out of the box (optional)"}
          </span>
          <input type="date" className="input-field" value={form.end_date ?? ""}
            required={isAnnual}
            onChange={(e) => update("end_date", e.target.value)} />
        </label>
      </div>

      <label className="block">
        <span className="block text-sm">
          {basis === "total" ? "Total production value ($)" : "Production value ($/month)"}
        </span>
        <input type="number" min="0" step="1" className="input-field" value={form.value_amount}
          onChange={(e) => update("value_amount", Number(e.target.value))} required />
        <p className="text-xs text-farm-muted mt-1">
          {basis === "total"
            ? "Spread evenly across the plant's life."
            : "Accrues evenly day-by-day while the plant is producing, starting at its first pick if you enter one."}
        </p>
      </label>

      {isDormant && (
        <div className="block">
          <span className="block text-sm mb-1">Producing months</span>
          <div className="flex flex-wrap gap-1.5">
            {MONTH_ABBR.map((label, i) => {
              const m = i + 1;
              const on = form.seasonal_months.includes(m);
              return (
                <button type="button" key={m} onClick={() => toggleMonth(m)}
                  className={`px-2 py-1 rounded text-xs border ${
                    on
                      ? "bg-farm-green text-white border-farm-green"
                      : "border-farm-dark/20 text-farm-muted"
                  }`}>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <label className="block">
        <span className="block text-sm">Notes</span>
        <input className="input-field" value={form.notes ?? ""}
          onChange={(e) => update("notes", e.target.value)} />
      </label>

      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={isPending}>
          {isPending ? "Saving…" : isEdit ? "Save planting" : "Add planting"}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={isPending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
