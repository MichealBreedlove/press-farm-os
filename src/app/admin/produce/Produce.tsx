"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { UNIT_TYPES } from "@/lib/constants";
import { formatDateShort, formatDateTimePacific } from "@/lib/utils";
import { afterChange, cropUnits, isStockChange, parseQuantity, practice, sameStock,
  type Balance, type Crop, type ProduceData, type Reference, type StockAction, type StockChange } from "@/lib/produce";

const field = "mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base font-normal";
const panel = "rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const primary = "min-h-12 w-full rounded-xl bg-farm-green-dark px-3 py-2 font-semibold text-white disabled:opacity-50";
const labels = { count:"Count", harvest:"Add harvest", use:"Use", waste:"Waste" };
const show = (amount:number,unit:string) => amount.toLocaleString("en-US") + " " + unit.toUpperCase();
const unique = (values:string[]) => Array.from(new Set(values));

function cropList(data: ProduceData) {
  const all = new Map(data.crops.map(c => [c.id,c]));
  const stock = new Map<string,Balance[]>();
  for (const b of data.balances) {
    const group = stock.get(b.item_id) ?? [];
    group.push(b);
    stock.set(b.item_id,group);
    if (!all.has(b.item_id)) all.set(b.item_id, { id:b.item_id, name:b.item_name,
      unit_type:null, yield_unit:null, is_archived:true });
  }
  const active = new Set([...data.balances,...(data.harvested ?? []),...(data.delivered ?? [])].map(b => b.item_id));
  return Array.from(all.values()).filter(c => !c.is_archived || active.has(c.id))
    .map(c => ({ ...c, stock:stock.get(c.id) ?? [],
      recent:active.has(c.id) }))
    .sort((a,b) => Number(!!b.stock.length) - Number(!!a.stock.length) ||
      Number(b.recent) - Number(a.recent) || a.name.localeCompare(b.name));
}

export default function Produce({initial,preview,sample=false}:{initial:ProduceData;preview:boolean;sample?:boolean}) {
  const [demo,setDemo] = useState(initial);
  const [search,setSearch] = useState("");
  const [counted,setCounted] = useState(false);
  const [selected,setSelected] = useState("");
  const [limit,setLimit] = useState(20);
  const data = preview ? demo : initial;
  const rows = useMemo(() => cropList(data), [data]);
  const crop = rows.find(c => c.id === selected);
  const filtered = rows.filter(c => (!counted || c.stock.length) && c.name.toLowerCase().includes(search.trim().toLowerCase()));
  const count = rows.filter(c => c.stock.length).length;
  const heading = useRef<HTMLHeadingElement>(null);
  function open(id:string) {
    setSelected(id);
    requestAnimationFrame(() => heading.current?.focus());
  }
  return <main id="main" className="min-h-screen bg-farm-cream pb-28 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="bg-farm-green-dark text-white">
      <div className="mx-auto max-w-3xl px-3 pb-5 pt-1 sm:px-6">
        {!sample && <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Link prefetch={false} href="/admin/dashboard" className="inline-flex min-h-11 items-center gap-1 font-semibold">
            <ArrowLeft size={16} aria-hidden />Today</Link>
          <Link prefetch={false} href="/admin/growing?section=operations" className="inline-flex min-h-11 items-center gap-1 font-semibold">
            Farm operations<ArrowRight size={16} aria-hidden /></Link>
        </div>}
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-white/85">{formatDateShort(data.today)} · Pacific</p>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Produce inventory</h1>
        <p className="mt-2 text-white/90">Track what stays in storage. Skip produce that goes straight to a kitchen.</p>
      </div>
    </header>
    <div className="mx-auto max-w-3xl space-y-4 px-3 pt-4 sm:px-6">
      {preview && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
        <strong>Practice mode.</strong> Stock starts blank. Changes reset on refresh. Harvest and delivery records are read-only.
      </p>}
      <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">{crop?.name ?? "What’s in storage?"}</h2>
      {crop ? <CropDetail key={crop.id} crop={crop} data={data} back={() => open("")}
        simulate={preview ? change => setDemo(prev => practice(prev,change,new Date().toISOString())) : undefined} />
        : <>
          <div className="space-y-3">
            <label className="relative block font-semibold">Find a crop
              <Search className="absolute bottom-3.5 left-3 text-stone-500" size={20} aria-hidden />
              <input type="search" className={field+" pl-10"} value={search} placeholder="Search by crop name"
                onChange={e => {setSearch(e.target.value);setLimit(20);}} />
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-stone-200 bg-white p-1">
              {[false,true].map(v => <button key={String(v)} type="button" aria-pressed={counted===v}
                className={"min-h-11 rounded-lg px-2 font-semibold "+(counted===v ? "bg-farm-green-dark text-white" : "text-farm-green-dark")}
                onClick={() => {setCounted(v);setLimit(20);}}>{v ? "Counted ("+count+")" : "All crops"}</button>)}
            </div>
          </div>
          <p className="text-stone-600">Choose a crop to count it, add a harvest, record use or log waste.</p>
          {filtered.length===0 && <p role="status">{counted && !count ? "No counts yet. Choose All crops to start." : "No matches. Try another name or check All crops."}</p>}
          <ul className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white">
            {filtered.slice(0,limit).map(c => <li key={c.id}>
              <button type="button" onClick={() => open(c.id)}
                className="flex min-h-16 w-full items-center gap-2 px-4 py-3 text-left hover:bg-stone-50">
                <span className="min-w-0 flex-1 text-base font-semibold">{c.name}
                  {c.is_archived && <span className="block text-xs text-stone-600">Archived</span>}
                  {c.recent && !c.stock.length && <span className="block text-xs text-stone-600">Recent activity</span>}
                </span>
                <span className="max-w-[48%] text-right tabular-nums">
                  {c.stock.length ? c.stock.map(b => <strong key={b.unit} className="block text-base text-farm-green-dark">{show(b.amount,b.unit)}</strong>)
                    : <span className="text-stone-600">Not counted</span>}
                </span>
                <ArrowRight size={18} className="shrink-0 text-stone-500" aria-hidden />
              </button>
            </li>)}
          </ul>
          {filtered.length>limit && <button type="button" className={primary} onClick={() => setLimit(limit+20)}>Show more crops</button>}
        </>}
    </div>
  </main>;
}

type Simulate = (change:StockChange) => void;

function CropDetail({crop,data,back,simulate}:{
  crop:Crop & {stock:Balance[]};data:ProduceData;back:()=>void;simulate?:Simulate;
}) {
  const units = unique([...(crop.is_archived ? [] : cropUnits(crop)), ...crop.stock.map(b => b.unit)]);
  const [choice,setChoice] = useState("");
  const [locked,setLocked] = useState(false);
  const unit = units.includes(choice) ? choice : units.length===1 ? units[0] : "";
  const balance = crop.stock.find(b => b.unit === unit);
  const history = data.movements.filter(m => sameStock(m,crop.id,unit));
  const entries = (rows:Reference[] | null) => {
    if (!rows) return "Unavailable";
    return rows.filter(r => r.item_id === crop.id).map(r => show(r.quantity,r.unit)).join(" · ") || "None recorded";
  };
  return <div className="space-y-4">
    <button type="button" onClick={back} disabled={locked} className="inline-flex min-h-11 items-center gap-1 font-semibold text-farm-green-dark">
      <ArrowLeft size={16} aria-hidden />Back to crops</button>
    <section className={panel+" space-y-4"}>
      {crop.is_archived && <p>Archived crop. You can still update previously counted stock.</p>}
      {units.length===0 ? <p role="alert">No stock unit available. Check the crop in the catalog before counting.</p> :
        <label className="block font-semibold">Stock unit
          <select value={unit} disabled={locked} onChange={e => setChoice(e.target.value)} className={field}>
            {!unit && <option value="">Choose a unit</option>}
            {units.map(u => <option key={u} value={u}>{UNIT_TYPES.find(t => t.value===u)?.description ?? u} ({u.toUpperCase()})</option>)}
          </select>
        </label>}
      {units.length>1 && <p className="text-stone-600">Each unit has a separate count. Use one unit per batch.</p>}
      {unit && <StockForm key={unit+"-"+(balance?.revision ?? 0)} crop={crop} unit={unit} balance={balance}
        simulate={simulate} lock={setLocked} />}
    </section>
    <section className={panel+" space-y-3"}>
      <h3 className="text-lg font-semibold">Last 7 days · {formatDateShort(data.since)} – {formatDateShort(data.today)}</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl bg-stone-100 p-3">Measured planting harvests<strong className="block text-base">{entries(data.harvested)}</strong></div>
        <div className="rounded-xl bg-stone-100 p-3">Logged deliveries, including extras<strong className="block text-base">{entries(data.delivered)}</strong></div>
      </div>
      <p className="text-stone-600">For comparison only. Estimated picks are excluded. Harvests and deliveries never change storage automatically.</p>
      {unit && <>
        <h3 className="pt-2 text-lg font-semibold">Storage activity · {unit.toUpperCase()}</h3>
        {history.length===0 ? <p>No storage entries this week.</p> :
          <><dl className="grid grid-cols-3 gap-2">
            {(["harvest","use","waste"] as const).map((a,i) => <div key={a} className="rounded-xl bg-stone-100 p-2">
              <dt>{["Added","Used","Wasted"][i]}</dt>
              <dd className="font-semibold tabular-nums">{show(history.reduce((sum,m) => sum+(m.action===a ? Math.round(m.quantity*1000) : 0),0)/1000,unit)}</dd>
            </div>)}
          </dl>
          <ol className="divide-y divide-stone-200">
            {history.map(m => <li key={m.id} className="space-y-1 py-3">
              <p className="flex flex-wrap justify-between gap-2">
                <strong>{labels[m.action]} · {show(m.quantity,m.unit)}</strong>
                <span>{m.before_qty===null ? "First count" : show(m.before_qty,m.unit)} → {show(m.after_qty,m.unit)}</span>
              </p>
              {m.note && <p>{m.note}</p>}
              <p className="text-stone-600">{m.actor_name} · {formatDateTimePacific(m.created_at)} PT</p>
            </li>)}
          </ol></>}
      </>}
    </section>
  </div>;
}

export function StockForm({crop,unit,balance,simulate,lock}:{
  crop:Crop;unit:string;balance?:Balance;simulate?:Simulate;lock:(v:boolean)=>void;
}) {
  const router = useRouter();
  const [action,setAction] = useState<StockAction>(balance ? "harvest" : "count");
  const [amount,setAmount] = useState("");
  const [note,setNote] = useState("");
  const [status,setStatus] = useState<"edit"|"saving"|"retry"|"refresh"|"saved">("edit");
  const [error,setError] = useState("");
  const sending = useRef(false);
  const pending = useRef<StockChange | null>(null);
  const quantity = parseQuantity(amount);
  const before = balance?.amount ?? null;
  const after = quantity === null ? null : afterChange(before,action,quantity);
  const reason = action==="waste" || (action==="count" && !!balance);
  const help = {
    count:balance ? "Enter the new total in storage. This replaces the previous count." :
      "Count everything already in storage, including today’s harvest. Enter 0 if it’s empty.",
    harvest:"Add only produce newly put into storage since the last count.",
    use:"Subtract what left storage for a kitchen or another use. Record it once.",
    waste:"Subtract spoiled or discarded produce and explain why.",
  };
  const ready = after!==null && (!reason || note.trim().length>0);
  const verb = action==="count" && balance ? "Recount" : labels[action];

  async function submit(e:FormEvent) {
    e.preventDefault();
    if (sending.current || !ready || quantity===null || !["edit","retry"].includes(status)) return;
    const change = pending.current ?? { id:crypto.randomUUID(), item_id:crop.id, unit,
      action, quantity, revision:balance?.revision ?? 0, note:note.trim() };
    if (!isStockChange(change)) {
      setError("Check the amount and reason before saving.");
      return;
    }
    if (simulate) {
      simulate(change);
      return;
    }
    sending.current=true;
    pending.current=change;
    lock(true);
    setError("");
    setStatus("saving");
    try {
      const res = await fetch("/api/produce",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(change),signal:AbortSignal.timeout(20000)});
      const body = await res.json();
      if (res.ok && body?.ok===true) {
        setStatus("saved");
        lock(false);
        router.refresh();
      } else if ([400,401,403,409,415].includes(res.status)) {
        setStatus("refresh");
        lock(false);
        setError(res.status===409 ? "Stock or catalog changed. Check the latest count before trying again."
          : "Change declined. Check your access, amount and reason.");
      } else throw new Error("Unconfirmed");
    } catch {
      // On a lost response, the identical request ID and payload must survive retry.
      setError("Save not confirmed. Retry this same entry or refresh to check storage activity.");
      setStatus("retry");
    } finally {
      sending.current=false;
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    <div className="rounded-xl bg-farm-cream p-3">
      <p className="font-semibold text-farm-green-dark">On hand</p>
      <p aria-live="polite" className="text-3xl font-semibold tabular-nums">{before===null ? "Not counted" : show(before,unit)}</p>
      {balance && <p className="mt-1 text-xs text-stone-600">Updated {formatDateTimePacific(balance.updated_at)} PT</p>}
    </div>
    <fieldset disabled={status!=="edit"} className="min-w-0 space-y-3">
      <legend className="text-lg font-semibold">{balance ? "What changed?" : "Start with a physical count"}</legend>
      {balance && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(["harvest","use","waste","count"] as const).map(a => <button type="button" key={a}
          aria-pressed={a===action} onClick={() => {
            if (a!==action) {setAction(a);setAmount("");setNote("");setError("");}
          }} className={"min-h-12 rounded-xl border px-2 font-semibold "+(a===action
            ? "border-farm-green-dark bg-farm-green-dark text-white" : "border-stone-300 text-farm-green-dark")}>
          {a==="count" ? "Recount" : labels[a]}
        </button>)}
      </div>}
      <p>{help[action]}</p>
      <label className="block font-semibold">Quantity ({unit.toUpperCase()})
        <input required inputMode="decimal" autoComplete="off" placeholder="Enter amount" className={field}
          maxLength={14} value={amount} onChange={e => setAmount(e.target.value)} />
      </label>
      {amount && after===null && <p role="alert" className="font-semibold text-red-800">
        {quantity!==null && before!==null && quantity>before && (action==="use" || action==="waste")
          ? "More than on hand. Check the quantity and unit."
          : "Check the amount. Use up to 3 decimal places. Only a count can be zero. Maximum stock is 1,000,000."}
      </p>}
      <label className="block font-semibold">{reason ? "Reason (required)" : "Note (optional)"}
        <input required={reason} maxLength={160} className={field} value={note} onChange={e => setNote(e.target.value)}/>
      </label>
    </fieldset>
    {after!==null && <p role="status" className="rounded-xl bg-stone-100 p-3">
      {crop.name} · {verb} {show(quantity!,unit)}<strong className="block text-lg">After this entry · {show(after,unit)}</strong>
    </p>}
    {error && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-950">{error}</p>}
    {status==="saved" ? <p role="status">Saved. Refreshing stock…</p> :
      status!=="refresh" && <button className={primary} disabled={!ready || status==="saving"} type="submit">
        {status==="saving" ? "Saving…" : status==="retry" ? "Retry same entry" :
          (simulate ? "Practice · " : "Confirm · ")+verb}
      </button>}
    {(status==="retry" || status==="refresh" || status==="saved") && <button type="button"
      className="min-h-11 font-semibold underline" onClick={() => window.location.reload()}>Refresh to check stock</button>}
  </form>;
}
