"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { StockForm } from "@/app/admin/produce/Produce";
import { practice as applyPractice, type StockChange } from "@/lib/produce";
import { harvestSummary, reconcile, type ReconciliationData, type FieldRow } from "@/lib/reconciliation";
import { formatDateShort } from "@/lib/utils";

const panel="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const quiet="text-sm text-stone-600";
const action="inline-flex min-h-11 items-center rounded-xl bg-farm-green-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const show=(n:number|null,unit:string)=>n===null ? "Unavailable" : n.toLocaleString("en-US",{maximumFractionDigits:3})+" "+unit.toUpperCase();

export function sampleReconciliation():ReconciliationData {
  const id="00000000-0000-4000-8000-000000000011";
  const name="Golden Frills Mustard";
  const today="2027-01-12";
  const stamp="2027-01-11T17:00:00Z";
  const fields:FieldRow[]=[1,2,3,4].map(n=>({
    id:String(n),crop_name:name,item_id:id,variety:null,location:null,
    location_place:"farm",location_quadrant:3,location_rows:String(n),
    harvest_start:n===4 ? "2027-01-10" : "2026-12-01", harvest_end:n===4 ? "2027-01-20" : "2026-12-28",
    termination_date:n===4 ? null : "2026-12-29", status:n===4 ? "harvesting" : "terminated",
    quantity:null,quantity_unit:null,bed_feet:20,harvest_size:"full",
  }));
  const harvests=harvestSummary(today, fields, [8,10,12,6,1].map((quantity,i)=>({
    id:"cut"+i,planting_id:String(Math.min(i+1,4)),quantity,unit:"lg",
    harvested_on:i<3 ? "2026-12-20" : today,source:i===4 ? "pick" : "manual",field_estimate:i===4,
  })));
  return {harvests,produce:{
    today,since:"2027-01-06",crops:[{id,name,unit_type:"lg,sm",yield_unit:null,is_archived:false}],
    balances:[{item_id:id,item_name:name,unit:"lg",revision:1,amount:4,updated_at:stamp}],
    movements:[{id:"first-count",item_id:id,unit:"lg",action:"count",quantity:4,before_qty:null,
      after_qty:4,revision:1,created_at:stamp,note:"",actor_name:"Practice"}],
    harvested:[{item_id:id,quantity:6,unit:"lg"}],delivered:[{item_id:id,quantity:5,unit:"lg"}],
  }};
}

export default function Reconciliation(props:
  { initial:ReconciliationData; practice?:boolean } | { initial?:undefined; practice:true }
) {
  const practice = !!props.practice;
  const initial = useMemo(()=>props.initial ?? sampleReconciliation(),[props.initial]);
  const [demo,setDemo]=useState(initial.produce);
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState("");
  const [locked,setLocked]=useState(false);
  const [message,setMessage]=useState("");
  const [limit,setLimit]=useState(12);
  const [stockLimit,setStockLimit]=useState(12);
  const data=practice ? demo : initial.produce;
  const all=useMemo(()=>reconcile(data),[data]);
  const filter=query.trim().toLowerCase();
  const rows=all.filter(r=>r.crop.name.toLowerCase().includes(filter));
  const cuts=initial.harvests.filter(h=>[h.name,h.variety,h.where].join(" ").toLowerCase().includes(filter));
  const estimates=cuts.reduce((n,h)=>n+h.estimates,0);
  const measured=cuts.reduce((n,h)=>n+h.measured,0);
  const suggestions=Array.from(new Map(cuts.filter(h=>h.rate!==null).map(h=>[
    JSON.stringify([h.item,h.site,h.variety.toLowerCase(),h.size,h.unit]),h,
  ])).values());

  function simulate(change:StockChange) {
    const next=applyPractice(data,change,data.today+"T18:00:00Z");
    if (next===data) {
      setMessage("Could not verify the practice count. Review the unit and amount.");
      return;
    }
    setDemo(next);
    setSelected("");
    setMessage(change.action==="count" ? "Practice count saved. Refresh to reset." : "Practice change saved. Refresh to reset.");
  }

  return <main id="main" className="min-h-screen bg-farm-cream pb-24 text-stone-900 [overflow-wrap:anywhere]">
    <header className="bg-farm-green-dark text-white">
      <div className="mx-auto max-w-4xl space-y-2 px-4 py-5">
        {!practice && <Link href="/admin/dashboard" className="inline-flex min-h-11 items-center text-sm font-semibold">← Today</Link>}
        <h1 className="text-3xl font-semibold text-white">Harvest &amp; stock</h1>
        <p className="text-sm">Compare what was picked, what reached the kitchens and what stayed in storage.</p>
      </div>
    </header>
    <div className="mx-auto max-w-4xl space-y-5 px-3 pt-4 sm:px-4">
      {practice && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Practice mode. Stock changes reset on reload.</p>}
      <label className="block text-sm font-semibold">Find a crop
        <input type="search" placeholder="Crop name" disabled={locked} value={query} onChange={e=>{
          setQuery(e.target.value); setSelected(""); setMessage(""); setLimit(12); setStockLimit(12);
        }} className="mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base font-normal" />
      </label>
      <section aria-label="Yield evidence" className={panel+" space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Yield by planting</h2>
          <span className="text-sm font-medium tabular-nums">{measured} measured · {estimates} unconfirmed</span>
        </div>
        <p className={quiet}>Each total includes all confirmed cuts on that planting. The suggested rate is the median from at least three finished plantings with matching crop, site, variety, size and unit. Catalog rates take priority.</p>
        {estimates>0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          Confirm the actual quantity and source row on the harvest sheet. For past orders, correct the harvest log in the planting calendar. Estimates stay out of measured totals.
        </p>}
        {suggestions.map((h,i)=><div className="rounded-xl bg-farm-cream p-3 text-sm" key={i}>
          <p className="font-semibold text-farm-green-dark">{h.name} · {show(h.rate,h.unit)} per ft</p>
          <p className={quiet}>{[h.site,h.variety,h.size].filter(Boolean).join(" · ")} · {h.observations} finished plantings</p>
          {!practice && h.item && <Link href={"/admin/items/"+h.item} prefetch={false} className="inline-flex min-h-11 items-center underline">Review catalog yield</Link>}
        </div>)}
        {!cuts.length && <p className={quiet}>No matching planting harvests recorded.</p>}
        <ul className="divide-y divide-stone-200">
          {cuts.slice(0,limit).map((h,i)=><li key={i} className="space-y-1 py-3">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{h.name}{h.variety && " · "+h.variety}</strong>
              <span className="font-semibold tabular-nums">{h.measured ? show(h.quantity,h.unit) : "Awaiting measurement · "+h.unit.toUpperCase()}</span>
            </div>
            <p className={quiet}>{h.where} · {h.size} · {h.finished ? "Finished" : "In progress"} · Last cut {h.date}</p>
            <p className={quiet}>{h.feet ? h.feet+" row ft" : "Add planted feet"} · {h.measured} measured · {h.estimates} unconfirmed</p>
          </li>)}
        </ul>
        {cuts.length>limit && <button type="button" className={action} onClick={()=>setLimit(limit+12)}>Show more plantings</button>}
        {!practice && <Link href="/admin/crop-plan" prefetch={false} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold underline">Open planting calendar</Link>}
      </section>
      <section aria-label="Storage reconciliation" className="space-y-3">
        <h2 className="text-xl font-semibold">Storage check</h2>
        <p className={quiet}>{formatDateShort(data.since)} – {formatDateShort(data.today)} · 7 days, Pacific</p>
        <p className={quiet}>Only storage entries change the balance. Produce sent straight to a kitchen never needs a storage entry. Check each unit separately before adjusting.</p>
        {(!data.harvested || !data.delivered) && <p role="alert">Some activity could not load. Refresh before comparing totals.</p>}
        {message && <p role="status" className="text-sm font-semibold text-farm-green-dark">{message}</p>}
        {!rows.length && <p className={panel}>No matching stock or recent activity. Start with a physical count in Produce inventory.</p>}
        {rows.slice(0,stockLimit).map(r=>{
          const label=r.crop.name+" · "+r.unit.toUpperCase();
          return <article key={r.key} className={panel+" space-y-3"}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="font-semibold">{label}</h3>
              <strong className="text-farm-green-dark">{r.balance ? show(r.balance.amount,r.unit)+" on hand" : "Not counted"}</strong>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
              {([["Measured",r.picked],["Delivered",r.delivered],["Stored",r.stored],["Used",r.used],["Waste",r.waste]] as const)
                .map(([title,n])=><div key={title} className="rounded-lg bg-stone-100 p-2">
                  <dt className={quiet}>{title}</dt><dd className="font-medium tabular-nums">{show(n,r.unit)}</dd>
                </div>)}
            </dl>
            {r.status==="check" ? <p role="alert" className="text-sm text-red-800">Recent movements do not match the saved balance. Refresh and review storage history before changing this unit.</p>
            : r.status==="inactive" ? <p className={quiet}>Check the catalog item and unit before counting.</p>
            : <>
              <p className={quiet}>{r.status==="count" ? "Count only what is currently in storage." :
                r.changes.length ? "Recent movements agree with the saved balance." : "No storage entries this week."}</p>
              <button type="button" aria-expanded={selected===r.key} disabled={locked}
                aria-label={(selected===r.key ? "Close" : "Check stock")+" · "+label}
                className={action} onClick={()=>{setSelected(selected===r.key ? "" : r.key); setMessage("");}}>
                {selected===r.key ? "Close" : "Check stock"}
              </button>
              {selected===r.key && <StockForm key={r.balance?.revision ?? 0} crop={r.crop} unit={r.unit}
                balance={r.balance} simulate={practice ? simulate : undefined} lock={setLocked} />}
            </>}
          </article>;
        })}
        {rows.length>stockLimit && <button type="button" className={action} onClick={()=>setStockLimit(stockLimit+12)}>Show more crops</button>}
        {!practice && <Link href="/admin/produce" prefetch={false} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold underline">Produce inventory &amp; recent activity</Link>}
      </section>
    </div>
  </main>;
}
