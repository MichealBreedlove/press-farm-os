"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { DemandSuggestion } from "@/lib/microgreens/demand-history";
import { DOW_LABELS, FORECAST_LOOKBACK_WEEKS } from "@/lib/microgreens/constants";
import { YIELD_UNITS, YIELD_UNIT_LABELS, type YieldUnit } from "@/lib/microgreens/types";
import type { MicrogreenCrop, MicrogreenDemand } from "@/types/database";

type Restaurant = { id: string; name: string };

/** ISO date of the Monday of the current week — a sensible default anchor. */
function thisWeekMondayIso(): string {
  const d = new Date();
  const day = d.getDay(); // 0 = Sun
  const diff = (day + 6) % 7; // days since Monday
  d.setDate(d.getDate() - diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type Target = Pick<MicrogreenDemand, "id" | "crop_id" | "restaurant_id" | "day_of_week" |
  "target_quantity" | "target_unit" | "interval_weeks" | "effective_from" | "effective_to">;

type Props = {
  crops: Pick<MicrogreenCrop,"id" | "name">[];
  restaurants: Restaurant[];
  demand: Target[];
  suggestions?: DemandSuggestion[] | null;
  onPractice?: (rows:Target[])=>void;
};

type EditingCell = {
  crop_id: string;
  restaurant_id: string | null;
  dow: number;
  cropName: string;
  context: string;
  suggestion?: DemandSuggestion;
};

export function DemandGrid({ crops, restaurants, demand, suggestions, onPractice }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState<EditingCell | null>(null);

  function rowsFor(crop_id: string, restaurant_id: string | null, dow: number) {
    return demand.filter(
      (d) =>
        d.crop_id === crop_id &&
        (d.restaurant_id ?? null) === restaurant_id &&
        d.day_of_week === dow,
    );
  }

  function summarizeCell(rows: Target[]): string {
    const byUnit = new Map<string, number>();
    for (const r of rows) {
      const u = r.target_unit;
      const q = Number(r.target_quantity ?? 0);
      if (!u || q <= 0) continue;
      byUnit.set(u, (byUnit.get(u) ?? 0) + q);
    }
    if (byUnit.size === 0) return "—";
    const base = Array.from(byUnit.entries())
      .map(([u, q]) => `${q} ${YIELD_UNIT_LABELS[u as YieldUnit] ?? u.toUpperCase()}`)
      .join(" · ");
    const interval = rows.find((r) => (r.interval_weeks ?? 1) > 1)?.interval_weeks;
    return interval ? `${base} ⟳${interval}w` : base;
  }

  const columns: Array<{ restaurant: Restaurant | null; dow: number; label: string }> = [];
  for (const r of restaurants) {
    for (const dow of [1, 4, 6]) {
      columns.push({ restaurant: r, dow, label: `${r.name} ${DOW_LABELS[dow]}` });
    }
  }
  for (const dow of [1, 4, 6]) {
    columns.push({ restaurant: null, dow, label: `Farm-wide ${DOW_LABELS[dow]}` });
  }

  const available = (suggestions ?? []).filter(s =>
    !rowsFor(s.crop_id,s.restaurant_id,s.day_of_week).length && !rowsFor(s.crop_id,null,s.day_of_week).length);
  return (
    <div className="min-w-0">
      {suggestions === null && <p role="status">Delivery history is unavailable. You can still edit saved targets.</p>}
      {available.length > 0 && <section aria-label="Suggested targets" className="mb-5 space-y-2 rounded-2xl border border-farm-dark/10 bg-white p-4">
        <h2 className="font-display text-lg">Suggested targets</h2>
        <p className="text-sm text-farm-muted">
          Average per delivery date over the last {FORECAST_LOOKBACK_WEEKS} weeks, rounded to the nearest half unit.
          We group Sun–Mon under Monday, Tue–Thu under Thursday and Fri–Sat under Saturday.
          Each suggestion uses at least two dates and excludes extras. Review it before saving.
        </p>
        {available.map(s => {
          const cropName = crops.find(c=>c.id===s.crop_id)?.name;
          const kitchen = restaurants.find(r=>r.id===s.restaurant_id)?.name;
          if (!cropName || !kitchen) return null;
          const context = kitchen+" "+DOW_LABELS[s.day_of_week];
          return <button type="button" key={[s.crop_id,s.restaurant_id,s.day_of_week,s.unit].join("/")}
            className="flex min-h-11 w-full flex-wrap items-center justify-between gap-1 rounded-xl bg-farm-cream px-3 py-2 text-left text-sm"
            onClick={()=>setEditing({cropName,context,crop_id:s.crop_id, restaurant_id:s.restaurant_id, dow:s.day_of_week, suggestion:s})}>
            <span>{cropName} · {context} · {s.dates} dates</span>
            <strong className="text-farm-green-dark">Review {s.quantity} {YIELD_UNIT_LABELS[s.unit]}</strong>
          </button>;
        })}
      </section>}
      <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr>
            <th className="text-left p-2 sticky left-0 bg-white z-10">Crop</th>
            {columns.map((c, i) => (
              <th key={i} className="p-2 text-xs whitespace-nowrap">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {crops.map((c) => (
            <tr key={c.id} className="border-t border-farm-muted/15">
              <td className="p-2 font-medium whitespace-nowrap sticky left-0 bg-white z-10">{c.name}</td>
              {columns.map((col, i) => {
                const rows = rowsFor(c.id, col.restaurant?.id ?? null, col.dow);
                const summary = summarizeCell(rows);
                return (
                  <td key={i} className="p-1 text-center">
                    <button
                      type="button" aria-label={c.name+" · "+col.label+" · "+summary}
                      className="min-h-11 px-2 py-1 hover:bg-farm-green/10 rounded min-w-[3rem] whitespace-nowrap text-xs"
                      onClick={() =>
                        setEditing({
                          crop_id: c.id,
                          restaurant_id: col.restaurant?.id ?? null,
                          dow: col.dow,
                          cropName: c.name,
                          context: col.label,
                        })
                      }
                    >
                      {summary}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="text-xs text-farm-muted mt-4">
        Click a cell to set per-unit demand (LG / SM / EA) for that crop × restaurant × delivery day.
        Empty cells mean no manual target.
      </p>

      {editing && (
        <CellEditor
          editing={editing}
          existing={rowsFor(editing.crop_id, editing.restaurant_id, editing.dow)}
          practice={!!onPractice}
          onClose={(refresh) => {
            setEditing(null);
            if (refresh && !onPractice) router.refresh();
          }}
          onSaved={rows => {
            setEditing(null);
            if (onPractice) {
              onPractice(demand.filter(d => d.crop_id !== editing.crop_id || d.restaurant_id !== editing.restaurant_id ||
                d.day_of_week !== editing.dow).concat(rows));
            } else router.refresh();
          }}
        />
      )}
    </div>
  );
}

function CellEditor({
  editing,
  existing,
  practice,
  onClose,
  onSaved,
}: {
  editing: EditingCell;
  existing: Target[];
  practice: boolean;
  onClose: (refresh:boolean) => void;
  onSaved: (rows:Target[]) => void;
}) {
  const initial = YIELD_UNITS.reduce<Record<YieldUnit, string>>((acc, u) => {
    const row = existing.find((r) => r.target_unit === u);
    acc[u] = row ? String(row.target_quantity ?? "") :
      editing.suggestion?.unit === u ? String(editing.suggestion.quantity) : "";
    return acc;
  }, { lg: "", sm: "", ea: "" } as Record<YieldUnit, string>);

  // Interval + anchor are shared across the unit rows in a cell.
  const initialInterval = existing.find((r) => (r.interval_weeks ?? 1) > 1)?.interval_weeks ?? 1;
  const initialStart =
    existing.find((r) => r.effective_from)?.effective_from ?? thisWeekMondayIso();

  const [values, setValues] = useState<Record<YieldUnit, string>>(initial);
  const [interval, setInterval] = useState<number>(initialInterval);
  const [startDate, setStartDate] = useState<string>(initialStart);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep confirmed operations across a partial save. Retrying must not repeat a POST.
  const confirmed = useRef([...existing]);
  const written = useRef(new Set<YieldUnit>());
  const attempted = useRef(false);
  const ambiguous = existing.some(r => !r.target_unit || !YIELD_UNITS.includes(r.target_unit)) ||
    new Set(existing.map(r=>r.target_unit)).size !== existing.length;
  function close() {
    if (!saving) onClose(attempted.current);
  }

  async function save() {
    if (saving || ambiguous) return;
    if (interval > 1 && !startDate) return setError("Choose a start date.");
    if (YIELD_UNITS.some(u => {
      const raw = values[u].trim();
      return raw && (!/^(?:\d+\.?\d*|\.\d+)$/.test(raw) || !Number.isFinite(Number(raw)));
    })) return setError("Enter a nonnegative number for each quantity.");
    const cadenceChanged = interval !== initialInterval || (interval > 1 && startDate !== initialStart);
    if (cadenceChanged && interval > 1 && existing.some(r => r.effective_to && startDate > r.effective_to)) {
      return setError("The start date must be on or before the seasonal end date.");
    }
    setSaving(true);
    setError(null);
    let unit: YieldUnit = "lg";
    try {
      for (const u of YIELD_UNITS) {
        unit = u;
        const n = Number(values[u].trim());
        const current = confirmed.current.find(r => r.target_unit === u);
        const original = existing.find(r => r.target_unit === u);
        const interval_weeks = !cadenceChanged && original ? original.interval_weeks : interval;
        const effective_from = !cadenceChanged && original ? original.effective_from : interval > 1 ? startDate : null;
        if (n === 0 && !current) continue;
        if (n > 0 && current && Number(current.target_quantity) === n &&
            current.interval_weeks === interval_weeks && current.effective_from === effective_from) continue;
        const fields = { target_quantity:n, target_unit:u, interval_weeks, effective_from };
        const body = { crop_id:editing.crop_id, restaurant_id:editing.restaurant_id,
          day_of_week:editing.dow, effective_to: original?.effective_to ?? null, ...fields };
        let saved: Target | null = n ? { ...body, id:current?.id ?? "sample-"+editing.crop_id+"-"+editing.restaurant_id+"-"+editing.dow+"-"+u } : null;
        if (!practice) {
          attempted.current = true;
          const res = await fetch("/api/microgreens/demand" + (current ? "/"+current.id : ""), {
            method: n === 0 ? "DELETE" : current ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: n === 0 ? undefined : JSON.stringify(current ? fields : body),
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok || res.redirected) throw new Error();
          const result = await res.json();
          if (n === 0) {
            if (result?.ok !== true) throw new Error();
          } else {
            const row = result?.demand;
            if (!row?.id || (current && row.id !== current.id) || row.target_unit !== u ||
                row.crop_id !== body.crop_id || row.restaurant_id !== body.restaurant_id ||
                row.day_of_week !== body.day_of_week || Number(row.target_quantity) !== n) throw new Error();
            saved = row;
          }
        }
        confirmed.current = confirmed.current.filter(r=>r.target_unit !== u);
        if (saved) confirmed.current.push(saved);
        written.current.add(u);
      }
      onSaved(confirmed.current);
    } catch {
      const done = Array.from(written.current).map(u=>YIELD_UNIT_LABELS[u]).join(", ");
      setError((done ? "Saved "+done+". " : "")+"Could not confirm "+YIELD_UNIT_LABELS[unit]+
        ". Your entries are still here. Retry or close to reload saved targets.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-3"
      onClick={close}
    >
      <div
        role="dialog" aria-modal="true" aria-labelledby="target-label"
        className="max-h-[92dvh] overflow-y-auto bg-white rounded-2xl w-full max-w-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-farm-dark/10 flex items-center justify-between">
          <div>
            <p className="text-[10px] tracking-wider uppercase text-farm-muted">Demand</p>
            <h3 id="target-label" className="font-display text-base text-farm-dark">
              {editing.cropName} · {editing.context}
            </h3>
          </div>
          <button
            type="button"
            onClick={close} disabled={saving}
            className="text-farm-muted text-xl leading-none min-w-[32px] min-h-[32px]"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        {ambiguous ? <p role="alert" className="p-5">These targets include multiple seasonal entries or legacy units. Review them separately before editing.</p> :
        <fieldset disabled={saving} className="min-w-0 px-5 py-4 space-y-3">
          {error && (
            <p role="alert" className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
              {error}
            </p>
          )}
          <p className="text-xs text-farm-muted leading-relaxed">
            Enter the quantity for this delivery day. A blank or zero removes that unit.
            {existing.some(r=>r.effective_to) && " Existing seasonal end dates are kept."}
          </p>
          {YIELD_UNITS.map((u) => (
            <label key={u} className="flex items-center gap-3">
              <span className="w-12 text-sm font-medium text-farm-dark">
                {YIELD_UNIT_LABELS[u]}
              </span>
              <input
                type="text" inputMode="decimal"
                value={values[u]}
                onChange={(e) => setValues({ ...values, [u]: e.target.value })}
                className="input-field min-w-0 flex-1"
                placeholder="0"
              />
            </label>
          ))}

          <div className="pt-2 border-t border-farm-dark/10 space-y-2">
            <label className="flex items-center gap-3">
              <span className="w-12 text-sm font-medium text-farm-dark">Every</span>
              <select
                value={interval}
                onChange={(e) => setInterval(Number(e.target.value))}
                className="input-field min-w-0 flex-1"
              >
                <option value={1}>Every week</option>
                <option value={2}>Every 2 weeks</option>
                <option value={3}>Every 3 weeks</option>
                <option value={4}>Every 4 weeks</option>
              </select>
            </label>
            {interval > 1 && (
              <label className="flex items-center gap-3">
                <span className="w-12 text-sm font-medium text-farm-dark">From</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="input-field min-w-0 flex-1"
                />
              </label>
            )}
            {interval > 1 && (
              <p className="text-[11px] text-farm-muted leading-snug">
                Counts every {interval} weeks from the start date — the in-between weeks are skipped.
              </p>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="flex-1 px-4 py-3 rounded-lg bg-farm-green text-white font-medium text-sm min-h-[44px] disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="px-4 py-3 rounded-lg border border-farm-dark/20 text-farm-muted text-sm min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </fieldset>}
      </div>
    </div>
  );
}
