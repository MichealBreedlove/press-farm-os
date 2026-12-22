"use client";

import { useState, type FormEvent } from "react";
import { formatCurrency } from "@/lib/utils";
import { costFigures, parseAllocation, type CostData, type CostCrop } from "@/lib/operations/costs";

type Props = { data: CostData; preview: boolean; onChange: (updated: CostData) => void };
const control = "mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base text-stone-900 focus:ring-2 focus:ring-farm-green";
const money = (n: number | null) => n === null ? "Unknown" : formatCurrency(n);
const label = (month: string) => new Date(month + "-01T12:00:00Z")
  .toLocaleDateString("en-US", { month:"short", year:"numeric", timeZone:"UTC" });
const amount = (value: string) => /^(?:\d{1,8}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) ? Number(value) : NaN;

function EditCosts({ data, crop, month, preview, onChange, busy, setBusy }: Props & {
  crop: CostCrop; month: string; busy: boolean; setBusy: (value:boolean) => void;
}) {
  const period = crop.periods[month];
  const [labor, setLabor] = useState(String(period.allocation?.labor ?? ""));
  const [other, setOther] = useState(String(period.allocation?.other ?? ""));
  const [area, setArea] = useState(String(period.allocation?.area ?? ""));
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const allocation = parseAllocation({ labor: amount(labor), other: amount(other), area: area === "" ? null : amount(area) });
    if (!allocation) {
      setMessage("Enter both costs, using 0 if none. Leave area blank or enter a positive area. Use up to two decimal places.");
      return;
    }
    let version = period.version;
    setBusy(true);
    try {
      if (!preview) {
        const response = await fetch("/api/admin/operations/costs", {
          method:"POST", headers:{ "Content-Type":"application/json" },
          body:JSON.stringify({ itemId: crop.id, month, version, allocation }),
        });
        const result = await response.json();
        if (!response.ok || !result.version) {
          setMessage(result.error || "Could not save costs. Refresh before trying again.");
          return;
        }
        version = result.version;
      }
      const periods = { ...crop.periods, [month]: { ...period, allocation, version } };
      onChange({ ...data, crops: data.crops.map(c => c.id === crop.id ? { ...c, periods } : c) });
      setMessage(preview ? "Trial applied to this screen only." : "Crop costs saved.");
    } catch {
      setMessage("Could not confirm the save. Refresh before trying again.");
    } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} onChange={() => setMessage("")} className="space-y-3 border-t border-stone-200 pt-4">
      <h3 className="text-lg font-semibold">{crop.name} · {label(month)}</h3>
      <p>Enter totals for this crop across the farm. These allocations do not add entries to Expenses. Count each cost once.</p>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-3">
        <label>Labor cost ($)
          <input className={control} inputMode="decimal" value={labor} onChange={e => setLabor(e.target.value)} placeholder="Total labor" />
        </label>
        <label>Other direct costs ($)
          <input className={control} inputMode="decimal" value={other} onChange={e => setOther(e.target.value)} placeholder="Seeds, supplies" />
        </label>
        <label>Growing area (sq ft)
          <input className={control} inputMode="decimal" value={area} onChange={e => setArea(e.target.value)} placeholder="Optional" />
        </label>
      </fieldset>
      <p className="text-stone-600">Use 0 for no cost. Use measured square feet, never row length.</p>
      <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white disabled:opacity-60">
        {busy ? "Saving…" : preview ? "Apply trial" : "Save monthly costs"}
      </button>
      <p role="status" className="font-medium">{message}</p>
    </form>
  );
}

export default function CostsPanel(props: Props) {
  const {data, preview} = props;
  const [item, setItem] = useState(data.crops[0]?.id ?? "");
  const [month, setMonth] = useState(data.months[0]);
  const [busy, setBusy] = useState(false);
  const crop = data.crops.find(c => c.id === item) ?? data.crops[0];
  if (!crop) return <p>No catalog crops found for this farm.</p>;
  return (
    <section aria-label="Crop costs" className="min-w-0 space-y-4 rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-900 [overflow-wrap:anywhere] sm:p-6">
      <header>
        <h2 className="text-xl font-semibold text-farm-green-dark">Crop costs and margin</h2>
        <p className="mt-1 text-stone-600">All locations · Current month through {data.today} compared with the previous full month.</p>
        {preview && <p className="mt-2 text-amber-950">Preview only. Trial costs disappear on refresh.</p>}
      </header>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0">Choose crop
          <select className={control} disabled={busy} value={crop.id} onChange={e => setItem(e.target.value)}>
            {data.crops.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="min-w-0">Month to edit
          <select className={control} disabled={busy} value={month} onChange={e => setMonth(e.target.value)}>
            {data.months.map(m => <option key={m} value={m}>{label(m)}</option>)}
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.months.map(m => {
          const period = crop.periods[m];
          const f = costFigures(period);
          return <article key={m} className={"space-y-2 rounded-xl p-3 " + (m === month ? "bg-farm-green-light" : "bg-stone-100")}>
            <h3 className="font-bold">{label(m)}{m === month ? " · Editing" : ""}</h3>
            <dl className="space-y-1 tabular-nums">
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Delivered value</dt><dd>{money(period.value)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Direct costs</dt><dd>{money(f.direct)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <dt>Direct margin</dt><dd>{money(f.margin)}{f.percent != null && " (" + f.percent.toLocaleString("en-US", { maximumFractionDigits:1 }) + "%)"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2"><dt>Value per sq ft</dt><dd>{money(f.perFoot)}</dd></div>
            </dl>
          </article>;
        })}
      </div>
      <p className="text-stone-600">Direct margin uses logged and finalized delivery value less allocated costs. It excludes overhead. Missing or incomplete records show as unknown.</p>
      <EditCosts {...props} key={crop.id + month} crop={crop} month={month} busy={busy} setBusy={setBusy} />
    </section>
  );
}
