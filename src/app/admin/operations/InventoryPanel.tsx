"use client";

import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import Link from "next/link";
import { reorderAmount } from "@/lib/operations/reorder";
import { SEEDS_ENABLED } from "@/lib/constants";
import { formatDateTimePacific } from "@/lib/utils";
import {
  applyChange, inventorySummary, lowSeed, mergeStock, readStock, stockActions, stockSites, StockError,
  type InventoryChange, type InventoryData, type Stock,
} from "@/lib/operations/inventory";

type Props = { data: InventoryData; site: string; preview: boolean; onSaving?:(busy:boolean)=>void; onChange: Dispatch<SetStateAction<InventoryData | null>> };
const input = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-stone-400 bg-white px-3 py-2 text-base text-stone-900";
const primary = "min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white disabled:opacity-60";
const link = "inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline underline-offset-4";
const amount = { type:"number", min:0, max:1000000000, step:"0.001", inputMode:"decimal" as const, required:true, className:input };
const qty = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits:3 });

function StockForm({ entry, site, save, close }: {
  entry: Stock | null; site: string; save:(change:unknown) => Promise<void>; close:() => void;
}) {
  const [action, setAction] = useState<InventoryChange["action"]>(entry ? "receive" : "create");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const raw = Object.fromEntries(fields);
    const update = {
      ...raw, action, id:entry?.id ?? raw.id, revision:entry?.revision ?? 0,
      amount: Number(raw.amount), threshold:Number(raw.threshold), unit:entry?.unit ?? raw.unit,
      target: raw.target ? Number(raw.target) : null,
    };
    setError("");
    setBusy(true);
    try {
      await save(update);
    } catch (e) {
      setError(e instanceof StockError ? e.message : "Could not confirm the count. Refresh before retrying.");
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl bg-stone-50 p-3">
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {entry && <label>Action
          <select className={input} value={action} onChange={e => { setAction(e.target.value as InventoryChange["action"]); setError(""); }}>
            {(["receive","use","count","edit"] as const).map(k => <option key={k} value={k}>{stockActions[k]}</option>)}
          </select>
        </label>}
        {(action === "create" || action === "edit") && <>
          <label>Supply name<input name="name" defaultValue={entry?.name} className={input} maxLength={80} required placeholder="e.g. Potting mix" /></label>
          <label>Category<select name="category" defaultValue={entry?.category} className={input}>
            <option>Supply</option><option>Fertilizer</option>
          </select></label>
          <label>Storage location<select name="site" className={input} defaultValue={entry?.site ?? (site === "all" ? "unplaced" : site)}>
            {Object.entries(stockSites).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          {!entry && <label>Unit<input name="unit" className={input} maxLength={24} required placeholder="e.g. bags, lb, gallons" /></label>}
          <label>Reorder at or below{entry && " (" + entry.unit + ")"}<input name="threshold" {...amount} defaultValue={entry?.threshold} /></label>
          <label>Restock to{entry && " (" + entry.unit + ")"} · optional
            <input name="target" {...amount} required={false} defaultValue={entry?.target ?? ""} placeholder="Above the reorder point" />
          </label>
        </>}
        {action !== "edit" && <label>{entry ? (action === "count" ? "New count in " : "Amount in ") + entry.unit : "Opening count"}
          <input key={action} {...amount} name="amount" />
        </label>}
      </fieldset>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button disabled={busy} className={primary}>{busy ? "Updating…" : entry ? "Apply change" : "Add to inventory"}</button>
        <button disabled={busy} type="button" className={link} onClick={close}>Cancel</button>
      </div>
    </form>
  );
}

export default function InventoryPanel({ data,site,preview,onChange,onSaving }: Props) {
  const [editing,setEditing] = useState("");
  const [query,setQuery] = useState("");
  const [low,setLow] = useState(false);
  const [lotView,setLotView] = useState("all");
  const [notice,setNotice] = useState("");
  const [saving,setSaving] = useState(false);
  const summary = inventorySummary(data,site);
  const matches = (name:string) => name.toLowerCase().includes(query.toLowerCase().trim());
  const supplies = data.stock.filter(s => (site === "all" || site === s.site) && matches(s.name) && (!low || s.quantity <= s.threshold))
    .sort((a,b) => Number(b.quantity <= b.threshold) - Number(a.quantity <= a.threshold) || a.name.localeCompare(b.name));
  const showLots=site==="all" || site==="unplaced";
  const lotFilters = [
    {id:"all",label:"All lots",count:data.seeds.length},
    {id:"low",label:"Low seed",count:data.seeds.filter(lowSeed).length},
    {id:"delivery",label:"Check delivery",count:data.seeds.filter(s=>s.checkDelivery).length},
    {id:"used",label:"Used up",count:data.seeds.filter(s=>s.status==="exhausted").length},
  ];
  const seeds = data.seeds.filter(s => showLots && matches(s.name) &&
    (low || lotView==="low" ? lowSeed(s) : lotView==="used" ? s.status==="exhausted" :
      lotView==="delivery" ? s.checkDelivery : true))
    .sort((a,b) => Number(a.status==="exhausted")-Number(b.status==="exhausted") ||
      Number(lowSeed(b))-Number(lowSeed(a)) || a.name.localeCompare(b.name));

  async function save(raw:unknown, current:Stock | null) {
    const input = { ...(raw as InventoryChange), id:current?.id ?? editing };
    let updated = applyChange(current,input,"Preview",new Date().toISOString());
    if (!preview) {
      setSaving(true);
      onSaving?.(true);
      try {
        const res = await fetch("/api/admin/operations/inventory", {
          method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(input), signal:AbortSignal.timeout(15000),
        });
        const result = await res.json();
        if (!res.ok || !result.stock) throw new StockError(result.error ?? "Refresh and check the inventory.");
        if (res.redirected || result.stock.id !== input.id || result.stock.revision !== input.revision + 1) {
          throw new StockError("Could not verify the saved revision. Refresh before retrying.");
        }
        updated = readStock(input.id, JSON.stringify(result.stock));
      } finally {
        setSaving(false);
        onSaving?.(false);
      }
    }
    onChange(latest => mergeStock(latest, updated));
    setNotice((preview ? "Preview only · " : "Saved · ") + updated.name + " · " + qty(updated.quantity) + " " + updated.unit + " at " + stockSites[updated.site]);
    setEditing(id => id === updated.id ? "" : id);
  }
  const create = editing && !data.stock.some(s => s.id === editing);

  return (
    <section aria-label="Inventory" className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 text-sm [overflow-wrap:anywhere] sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-semibold">Inventory</h2>
          <p>{summary.total} tracked · {summary.low} low · No orders placed automatically</p>
        </div>
        <button disabled={saving} className={primary} type="button" onClick={() => { setNotice(""); setEditing(crypto.randomUUID()); }}>Add supply</button>
      </header>
      {preview && <p className="rounded-lg bg-amber-50 p-3 text-amber-950">Practice changes stay on this page. Reload to restore the original counts.</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-950">{notice}</p>}
      {create && <StockForm key={editing} entry={null} site={site} save={raw => save(raw,null)} close={() => setEditing("")} />}
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-44">Find supplies or seeds
          <input className={input} type="search" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <label className="inline-flex min-h-11 items-center gap-2 font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-farm-green" checked={low} onChange={e => {setLotView("all");setLow(e.target.checked);}} />Low stock only
        </label>
      </div>
      {data.seedIssue && <p role="alert">Seed lots could not load. Totals cover supplies only.</p>}
      {!supplies.length && !seeds.length && <p>No matching items. Check the location and filters.</p>}
      <ul className="divide-y divide-stone-200">
        {supplies.map(s => (
          <li key={s.id} className="space-y-2 py-3">
            <div className="flex flex-wrap justify-between gap-2">
              <h3 className="text-base font-semibold">{s.name}</h3>
              <b className={s.quantity <= s.threshold ? "text-amber-900" : "text-farm-green-dark"}>
                {qty(s.quantity)} {s.unit}{s.quantity <= s.threshold && " · Reorder"}
              </b>
            </div>
            <p className="text-stone-600">{s.category} · {stockSites[s.site]} · Reorder at {qty(s.threshold)} {s.unit}
              {s.target != null && " · Restock to " + qty(s.target)}
            </p>
            {s.quantity <= s.threshold &&
              <p className="text-amber-900">{s.target == null ? "Set a restock target under Edit details to calculate an amount."
                : "Suggested refill · " + qty(reorderAmount(s)!) + " " + s.unit}</p>}
            {editing === s.id ? <StockForm entry={s} site={site} save={raw => save(raw,s)} close={() => setEditing("")} /> :
              <button type="button" disabled={saving} aria-label={"Adjust " + s.name} className={link} onClick={() => { setNotice(""); setEditing(s.id); }}>Adjust stock</button>}
            <details>
              <summary className="min-h-11 cursor-pointer py-3 font-medium">Recent changes</summary>
              <ul className="space-y-2">{s.history.map((h,i) => <li key={i}>
                <b>{stockActions[h.action]}</b> · {qty(h.previous)} → {qty(h.after)} {s.unit} · {stockSites[h.site]} · Reorder at {qty(h.threshold)}
                {h.target != null && " · Restock to " + qty(h.target)}
                <p className="text-stone-600">{h.actor} · {formatDateTimePacific(h.at)} Pacific</p>
              </li>)}</ul>
            </details>
          </li>
        ))}
      </ul>
      {SEEDS_ENABLED && showLots && !data.seedIssue && <div className="border-t border-stone-200 pt-4">
        <h3 className="text-base font-semibold">Seed lots</h3>
        <p>Counts include recorded sowings. Used-up lots stay in the history.</p>
        <div role="group" aria-label="Filter seed lots" className="my-3 flex flex-wrap gap-1">
          {lotFilters.map(f=><button type="button" key={f.id}
            aria-pressed={(low?"low":lotView)===f.id}
            onClick={()=>{setLow(false);setLotView(f.id);}}
            className={"min-h-11 rounded-lg px-3 font-semibold "+((low?"low":lotView)===f.id ?
              "bg-farm-green-dark text-white":"bg-stone-100 text-stone-800")}>
            {f.label} ({f.count})
          </button>)}
        </div>
        {lotView==="delivery" && <p className="mb-2 rounded-lg bg-amber-50 p-3 text-amber-950">
          These lots were entered before delivery. Check the packet and quantity before counting on them.
          After verifying a lot, edit it, add the delivery confirmation to its notes and save. Reload this list.
        </p>}
        {!seeds.length && !!supplies.length && <p>No seed lots match this view.</p>}
        {seeds.map(s => <div key={s.id} className="flex flex-wrap justify-between gap-2 border-b border-stone-100 py-3">
          {preview ? <span>{s.name}</span> : <Link prefetch={false} href={"/admin/seeds/" + s.id} className={link}>{s.name}</Link>}
          <b>{s.quantity == null ? "Count unknown" : qty(s.quantity) + " " + s.unit}{s.status==="exhausted" ? " · Used up" : lowSeed(s) ? " · Low" : ""}{s.checkDelivery && " · Check delivery"}</b>
        </div>)}
        {!preview && <Link prefetch={false} href="/admin/seeds" className={link}>Manage seed lots and counts →</Link>}
      </div>}
    </section>
  );
}
