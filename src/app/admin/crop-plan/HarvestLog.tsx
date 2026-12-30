"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { aboutAmount, harvestTotals } from "@/lib/planting-calendar";
import type { ExpectedYield, HarvestRecord } from "@/lib/planting-calendar";
import { isMeasuredHarvest } from "@/lib/yield-capture/measurement";
import { UNIT_TYPES } from "@/lib/constants";
import { shortDate } from "./format";

interface Props {
  plantingId: string;
  /** This planting's records, newest first. */
  records: HarvestRecord[];
  /** Units to offer: the crop's own first, then the rest. */
  units: string[];
  /** What the plan expected over the whole harvest, when it can be worked out. */
  expected: ExpectedYield | null;
  todayIso: string;
  onChange: (records: HarvestRecord[]) => void;
}

const unitLabel = (unit: string) => UNIT_TYPES.find((u) => u.value === unit)?.label ?? unit.toUpperCase();
const amount = (n: number) => String(Number(n.toFixed(3)));
const sectionTitle = "text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold";

/**
 * What a planting has given (build 3). Picks ticked on the pick list arrive
 * here on their own, with the amount that was ordered; anything picked outside
 * an order is added by hand, and any amount can be corrected. Nothing here
 * moves the planting's dates or feeds a dollar figure.
 */
export function HarvestLog({ plantingId, records, units, expected, todayIso, onChange }: Props) {
  const [day, setDay] = useState(todayIso);
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState(expected?.unit && units.includes(expected.unit) ? expected.unit : (units[0] ?? "ea"));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; qty: string } | null>(null);

  const confirmed = records.filter(isMeasuredHarvest);
  const totals = harvestTotals(confirmed);
  const pending = records.length - confirmed.length;
  const inExpectedUnit = expected ? (totals.find((t) => t.unit === expected.unit)?.quantity ?? 0) : 0;
  const sorted = [...records].sort((a, b) => b.harvested_on.localeCompare(a.harvested_on) || a.id.localeCompare(b.id));

  async function call(key: string, url: string, init: RequestInit): Promise<{ data?: HarvestRecord } | null> {
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const json = (await res.json().catch(() => ({}))) as { data?: HarvestRecord; error?: string };
      if (!res.ok) {
        setError(json.error ?? "That did not save. Try again.");
        return null;
      }
      return json;
    } catch {
      setError("That did not save. Check the connection and try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    const n = Number(qty);
    if (!(n > 0)) {
      setError("Enter the amount picked.");
      return;
    }
    const out = await call("add", `/api/plantings/${plantingId}/harvests`, {
      method: "POST",
      body: JSON.stringify({ harvested_on: day, quantity: n, unit }),
    });
    if (out?.data) {
      onChange([out.data, ...records]);
      setQty("");
    }
  }

  async function saveAmount(record: HarvestRecord) {
    const n = Number(editing?.qty);
    if (!(n > 0)) {
      setError("The amount must be above zero.");
      return;
    }
    const out = await call(record.id, `/api/plantings/${plantingId}/harvests/${record.id}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity: n, version: record.updated_at }),
    });
    if (out?.data) {
      const saved = out.data;
      onChange(records.map((r) => (r.id === saved.id ? saved : r)));
      setEditing(null);
    }
  }

  async function remove(record: HarvestRecord) {
    const out = await call(record.id, `/api/plantings/${plantingId}/harvests/${record.id}`, { method: "DELETE" });
    if (out) onChange(records.filter((r) => r.id !== record.id));
  }

  return (
    <section className="space-y-3" aria-label="Harvested so far">
      <h4 className={sectionTitle}>Measured harvest</h4>
      {pending>0 && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
        {pending} unconfirmed. Estimated amounts are excluded. Enter a measured amount only when you know what was picked.
      </p>}

      {totals.length > 0 ? (
        <p className="text-sm text-farm-dark">
          {totals.map((t) => `${amount(t.quantity)} ${unitLabel(t.unit)}`).join(" + ")}
          <span className="text-farm-muted">
            {" "}
            in {confirmed.length} pick{confirmed.length === 1 ? "" : "s"}
            {expected ? ` · the plan expected about ${aboutAmount(expected.total)} ${unitLabel(expected.unit)}` : ""}
          </span>
        </p>
      ) : (
        <p className="text-sm text-farm-muted">
          No measured picks yet. {expected ? `The plan expects about ${aboutAmount(expected.total)} ${unitLabel(expected.unit)}.` : ""}
        </p>
      )}
      {expected && inExpectedUnit > 0 && (
        <div className="h-1.5 rounded-full bg-farm-dark/10 overflow-hidden" aria-hidden="true">
          <div className="h-full bg-farm-green" style={{ width: `${Math.min(100, (inExpectedUnit / expected.total) * 100)}%` }} />
        </div>
      )}

      {sorted.length > 0 && (
        <ul className="divide-y divide-farm-dark/5 rounded-xl border border-farm-dark/10">
          {sorted.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-1 min-h-[44px]">
              <span className="text-sm text-farm-dark w-[5.5rem] whitespace-nowrap flex-shrink-0">{shortDate(r.harvested_on)}</span>
              {!isMeasuredHarvest(r) && <span className="rounded bg-amber-50 p-1 text-xs text-amber-950">
                Estimate · {r.id.slice(0,8).toUpperCase()}
              </span>}
              {editing?.id === r.id ? (
                <>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    aria-label="Amount picked"
                    value={editing.qty}
                    onChange={(e) => setEditing({ id: r.id, qty: e.target.value })}
                    className="input-field h-9 w-20 text-sm"
                  />
                  <span className="text-sm text-farm-muted">{unitLabel(r.unit)}</span>
                  <button type="button" disabled={busy!==null || !(Number(editing.qty)>0)} onClick={() => saveAmount(r)} className="ml-auto min-h-[36px] px-3 rounded-full bg-farm-green text-white text-xs font-medium disabled:opacity-50">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="min-h-[36px] px-2 text-xs text-farm-muted">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setEditing({ id: r.id, qty: isMeasuredHarvest(r) ? String(r.quantity) : "" })}
                    className="min-h-[36px] text-sm text-farm-dark underline decoration-farm-dark/20 underline-offset-2 tabular-nums"
                    aria-label={`Correct the amount: ${amount(r.quantity)} ${unitLabel(r.unit)}`}
                  >
                    {amount(r.quantity)} {unitLabel(r.unit)}
                  </button>
                  <span className="text-[11px] text-farm-muted truncate">{r.source === "pick" ? "pick list" : "added by hand"}</span>
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => remove(r)}
                    aria-label={`Remove the ${shortDate(r.harvested_on)} record`}
                    className="ml-auto w-11 h-11 -mr-2 inline-flex items-center justify-center text-farm-muted hover:text-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="form-label" htmlFor="pc-harvest-day">Picked on</label>
          <input id="pc-harvest-day" type="date" max={todayIso} value={day} onChange={(e) => setDay(e.target.value)} className="input-field h-11 w-auto" />
        </div>
        <div>
          <label className="form-label" htmlFor="pc-harvest-qty">Amount</label>
          <input id="pc-harvest-qty" type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} className="input-field h-11 w-24" />
        </div>
        <div>
          <label className="form-label" htmlFor="pc-harvest-unit">Unit</label>
          <select id="pc-harvest-unit" value={unit} onChange={(e) => setUnit(e.target.value)} className="input-field h-11 w-auto">
            {units.map((u) => (
              <option key={u} value={u}>{unitLabel(u)}</option>
            ))}
          </select>
        </div>
        <button type="button" disabled={busy === "add"} onClick={add} className="min-h-[44px] px-4 rounded-full border border-farm-green text-farm-green text-sm font-medium hover:bg-farm-cream disabled:opacity-50">
          Add a pick
        </button>
      </div>
      {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
      <p className="text-[11px] text-farm-muted leading-snug">
        Tap an amount to correct the harvest record. Saving confirms a measurement for this planting. Dates and deliveries stay unchanged.
      </p>
    </section>
  );
}
