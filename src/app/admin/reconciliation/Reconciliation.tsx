"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { StockForm } from "@/app/admin/produce/Produce";
import { parseQuantity, practice as applyPractice, type StockChange } from "@/lib/produce";
import { harvestSummary, practiceMeasurement, reconcile, type ReconciliationData, type FieldRow, type Cut, type PendingPick, type HarvestSummary } from "@/lib/reconciliation";
import { formatDateTimePacific, formatDateShort } from "@/lib/utils";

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
  const second="00000000-0000-4000-8000-000000000012";
  fields.push({...fields[3],id:"5",crop_name:"Rainbow chard",item_id:second,location_rows:"5",bed_feet:null});
  const records:Cut[]=[8,10,12,6,1].map((quantity,i)=>({
    id:"cut"+i,planting_id:String(Math.min(i+1,4)),quantity,unit:"lg",
    harvested_on:i<3 ? "2026-12-20" : today,source:i===4 ? "pick" : "manual",field_estimate:i===4,
    updated_at:stamp,order_item_id:i===4?"kitchen-1":null,
  }));
  for (const [i,kitchen] of ["Garden kitchen","Cafe"].entries()) {
    records.push({id:"sample0"+(i+1),planting_id:"5",quantity:2,unit:"bu",source:"pick",
      harvested_on:today,field_estimate:i===0 ? true : null,order_item_id:"line"+i,updated_at:stamp,
      order_items:{picked_at:i===0?"2027-01-12T17:15:00Z":"2027-01-12T17:30:00Z",orders:{restaurants:{name:kitchen}}}});
  }
  const harvests=harvestSummary(today,fields,records,{quadrants:{3:{rows:10,rowFeet:25}}});
  return {harvests,produce:{
    today,since:"2027-01-06",crops:[{id,name,unit_type:"lg,sm",yield_unit:null,is_archived:false},
      {id:second,name:"Chard mix",unit_type:"bu",yield_unit:null,is_archived:false}],
    balances:[{item_id:id,item_name:name,unit:"lg",revision:1,amount:4,updated_at:stamp}],
    movements:[{id:"first-count",item_id:id,unit:"lg",action:"count",quantity:4,before_qty:null,
      after_qty:4,revision:1,created_at:stamp,note:"",actor_name:"Practice"}],
    harvested:[{item_id:id,quantity:6,unit:"lg"}],delivered:[{item_id:id,quantity:5,unit:"lg"}],
  }};
}

function PickMeasurement({group,pick,simulate,lock,done}:{
  group:HarvestSummary;pick:PendingPick;simulate?:(id:string,amount:number)=>void;
  lock:(value:boolean)=>void;done:()=>void;
}) {
  const [amount,setAmount]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  const router=useRouter();
  const quantity=parseQuantity(amount);
  async function save(e:FormEvent) {
    e.preventDefault();
    if (sending.current || !pick.version || !quantity || error) return;
    if (simulate) { simulate(pick.id,quantity); return; }
    sending.current=true;
    setBusy(true);
    lock(true);
    try {
      const res=await fetch("/api/harvest/confirm",{
        method:"PATCH",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(20000),
        body:JSON.stringify({id:pick.id,plantingId:group.plantingId,version:pick.version,quantity}),
      });
      if (res.status===409) {
        setError("This pick changed. Refresh and check the current measurement.");
        return;
      }
      if (!res.ok || (await res.json()).ok!==true) throw new Error("Unconfirmed");
      done();
      router.refresh();
    } catch {
      setError("Could not confirm the save. Refresh and check this pick before trying again.");
    } finally {
      lock(false);
      setBusy(false);
      sending.current=false;
    }
  }
  return <form onSubmit={save} className="mt-2 space-y-2 rounded-xl bg-white p-3">
    <p className={quiet}>Only enter what you measured for this pick from {group.where}. Leave it unconfirmed if the amount or row is uncertain.</p>
    <label className="block text-sm font-semibold">Measured amount ({group.unit.toUpperCase()})
      <input required autoComplete="off" inputMode="decimal" value={amount} maxLength={14}
        disabled={busy || !!error} onChange={e=>setAmount(e.target.value)}
        className="mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 px-3 text-base font-normal" />
    </label>
    {amount && !quantity && <p role="alert">Use a positive amount up to 1,000,000 with up to three decimal places.</p>}
    {error ? <div role="alert"><p>{error}</p><button type="button" className="min-h-11 underline"
      onClick={()=>window.location.reload()}>Refresh records</button></div> :
      <button type="submit" className={action} disabled={busy || !quantity}>
        {busy ? "Saving…" : (simulate ? "Practice · " : "")+"Save measurement"}
      </button>}
  </form>;
}

export default function Reconciliation(props:
  { initial:ReconciliationData; practice?:boolean } | { initial?:undefined; practice:true }
) {
  const practice = !!props.practice;
  const initial = useMemo(()=>props.initial ?? sampleReconciliation(),[props.initial]);
  const [demo,setDemo]=useState(initial);
  const [pendingOnly,setPendingOnly]=useState(false);
  const [uncountedOnly,setUncountedOnly]=useState(false);
  const [review,setReview]=useState("");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState("");
  const [locked,setLocked]=useState(false);
  const [message,setMessage]=useState("");
  const [limit,setLimit]=useState(12);
  const [stockLimit,setStockLimit]=useState(12);
  const current=practice ? demo : initial;
  const data=current.produce;
  const all=useMemo(()=>reconcile(data,current.harvests),[data,current.harvests]);
  const filter=query.trim().toLowerCase();
  const names=useMemo(()=>new Map(data.crops.map(c=>[c.id,c.name])),[data.crops]);
  const matches=current.harvests.filter(h=>[h.name,h.variety,h.where,h.item && names.get(h.item)]
    .join(" ").toLowerCase().includes(filter));
  const matchingItems=new Set(matches.map(h=>h.item));
  const matching=all.filter(r=>r.crop.name.toLowerCase().includes(filter) || matchingItems.has(r.crop.id));
  const uncounted=matching.filter(r=>r.status==="count");
  const rows=uncountedOnly ? uncounted : matching;
  const cuts=pendingOnly ? matches.filter(h=>h.estimates>0) : matches;
  const estimates=matches.reduce((n,h)=>n+h.estimates,0);
  const measured=matches.reduce((n,h)=>n+h.measured,0);
  const suggestions=Array.from(new Map(cuts.filter(h=>h.rate!==null).map(h=>[
    JSON.stringify([h.item,h.site,h.variety.toLowerCase(),h.size,h.unit]),h,
  ])).values());

  function measure(id:string,amount:number) {
    const next=practiceMeasurement(current,id,amount);
    if (next===current) return;
    setDemo(next);
    setReview("");
    setNotice("Practice measurement saved. The cooler count is unchanged.");
  }

  function simulate(change:StockChange) {
    const next=applyPractice(data,change,data.today+"T18:00:00Z");
    if (next===data) {
      setMessage("Could not verify the practice count. Review the unit and amount.");
      return;
    }
    setDemo({...current,produce:next});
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
      {practice && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Practice mode. Measurements and counts reset on reload.</p>}
      <nav aria-label="Review shortcuts" className="grid grid-cols-2 gap-2 text-sm">
        <a href="#picks" className={panel+" text-farm-green-dark"}>
          <span className="block text-2xl font-semibold tabular-nums">{estimates}</span>Unconfirmed picks ↓
        </a>
        <a href="#cooler" className={panel+" text-farm-green-dark"}>
          <span className="block text-2xl font-semibold tabular-nums">{uncounted.length}</span>Opening counts ↓
        </a>
      </nav>
      <label className="block text-sm font-semibold">Find a crop
        <input type="search" placeholder="Crop name" disabled={locked} value={query} onChange={e=>{
          setQuery(e.target.value); setSelected(""); setMessage(""); setReview(""); setNotice(""); setLimit(12); setStockLimit(12);
        }} className="mt-1 min-h-12 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base font-normal" />
      </label>
      <section id="picks" aria-label="Yield evidence" className={panel+" scroll-mt-20 space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">Yield by planting</h2>
          <span className="text-sm font-medium tabular-nums">{measured} measured · {estimates} unconfirmed</span>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-farm-green" checked={pendingOnly} disabled={locked}
            onChange={e=>{setPendingOnly(e.target.checked);setReview("");setLimit(12);}} />Unconfirmed only
        </label>
        {notice && <p role="status" className="text-sm font-semibold text-farm-green-dark">{notice}</p>}
        <p className={quiet}>Only measured picks count toward yield. A rate needs three finished plantings with matching crop, site, variety, size and unit. Catalog rates take priority.</p>
        {estimates>0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          Review each pick separately. Recording a measurement leaves kitchen orders, deliveries and cooler counts unchanged.
        </p>}
        {!pendingOnly && suggestions.map((h,i)=><div className="rounded-xl bg-farm-cream p-3 text-sm" key={i}>
          <p className="font-semibold text-farm-green-dark">{h.name} · {show(h.rate,h.unit)} per ft</p>
          <p className={quiet}>{[h.site,h.variety,h.size].filter(Boolean).join(" · ")} · {h.observations} finished plantings</p>
          {!practice && h.item && <Link href={"/admin/items/"+h.item} prefetch={false} className="inline-flex min-h-11 items-center underline">Review catalog yield</Link>}
        </div>)}
        {!cuts.length && <p className={quiet}>{pendingOnly ? "No unconfirmed picks for this search." : "No matching planting harvests recorded."}</p>}
        <ul className="divide-y divide-stone-200">
          {cuts.slice(0,limit).map(h=><li key={h.plantingId+"/"+h.unit} className="space-y-1 py-3">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{h.name}{h.variety && " · "+h.variety}</strong>
              <span className="font-semibold tabular-nums">{h.measured ? show(h.quantity,h.unit) : "Awaiting measurement · "+h.unit.toUpperCase()}</span>
            </div>
            {h.item && names.has(h.item) && names.get(h.item)!==h.name &&
              <p className="text-sm font-medium text-farm-green-dark">Catalog · {names.get(h.item)}</p>}
            <p className={quiet}>{h.where} · {h.size} · {h.finished ? "Finished" : "In progress"} · Last cut {h.date}</p>
            <p className={quiet}>{h.feet ? h.feet+" planted ft" : h.rowLength ? h.rowLength+" ft per field row · planted feet unknown" : "Add planted feet"} · {h.measured} measured · {h.estimates} unconfirmed</p>
            {h.pending.map(pick=>{
              const open=review===pick.id;
              const reference=pick.id.slice(0,8).toUpperCase();
              return <div key={pick.id} className="mt-2 rounded-xl bg-amber-50 px-3 pt-3 pb-1 text-sm text-amber-950">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <strong>{[pick.date,pick.kitchen].filter(Boolean).join(" · ")}</strong>
                  <span>Estimate · {show(pick.estimate,h.unit)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <span className="text-xs">Pick {reference}{pick.checkedAt && " · Checked "+formatDateTimePacific(pick.checkedAt)+" PT"}</span>
                  {pick.version ? <button type="button" disabled={locked} aria-expanded={open}
                    aria-label={(open?"Cancel":"Measure")+" pick "+reference}
                    className="min-h-11 font-semibold text-farm-green-dark underline"
                    onClick={()=>{setReview(open?"":pick.id);setNotice("");setSelected("");}}>
                    {open?"Cancel":"Record measurement"}
                  </button> : <span className="py-2">Review in the planting calendar</span>}
                </div>
                {open && <PickMeasurement group={h} pick={pick} lock={setLocked} simulate={practice ? measure : undefined}
                  done={()=>{setNotice("Measurement saved. Cooler stock is unchanged.");setReview("");}} />}
              </div>;
            })}
          </li>)}
        </ul>
        {cuts.length>limit && <button type="button" className={action} onClick={()=>setLimit(limit+12)}>Show more plantings</button>}
        {!practice && <Link href="/admin/crop-plan" prefetch={false} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold underline">Open planting calendar</Link>}
      </section>
      <section id="cooler" aria-label="Storage reconciliation" className="scroll-mt-20 space-y-3">
        <h2 className="text-xl font-semibold">Storage check</h2>
        <p className={quiet}>{formatDateShort(data.since)} – {formatDateShort(data.today)} · 7 days, Pacific</p>
        <p className={quiet}>Count only what’s in the cooler. Skip crops sent straight to a kitchen. Harvest estimates never fill in a count.</p>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5 accent-farm-green" disabled={locked}
            checked={uncountedOnly} onChange={e=>{setUncountedOnly(e.target.checked);setSelected("");setStockLimit(12);}} />
          Needs an opening count ({uncounted.length})
        </label>
        {(!data.harvested || !data.delivered) && <p role="alert">Some activity could not load. Refresh before comparing totals.</p>}
        {message && <p role="status" className="text-sm font-semibold text-farm-green-dark">{message}</p>}
        {!rows.length && <p className={panel}>{uncountedOnly ? "No opening counts pending for these crops." : "No matching stock or recent activity. Start with a physical count in Produce inventory."}</p>}
        {rows.slice(0,stockLimit).map(r=>{
          const label=r.crop.name+" · "+r.unit.toUpperCase();
          return <article key={r.key} className={panel+" space-y-3"}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h3 className="font-semibold">{label}</h3>
              <strong className="text-farm-green-dark">{r.balance ? show(r.balance.amount,r.unit)+" on hand" : "Not counted"}</strong>
            </div>
            {r.pending>0 && <p className="text-sm text-amber-900">{r.pending} unconfirmed {r.pending===1 ? "pick" : "picks"} this week. Measured totals exclude these estimates.</p>}
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
              {([["Measured",r.picked],["Delivered",r.delivered],["Stored",r.stored],["Used",r.used],["Waste",r.waste]] as const)
                .map(([title,n])=><div key={title} className="rounded-lg bg-stone-100 p-2">
                  <dt className={quiet}>{title}</dt><dd className="font-medium tabular-nums">{title==="Measured" && n===0 && r.pending>0 ? "Unconfirmed" : show(n,r.unit)}</dd>
                </div>)}
            </dl>
            {r.status==="check" ? <p role="alert" className="text-sm text-red-800">Recent movements do not match the saved balance. Refresh and review storage history before changing this unit.</p>
            : r.status==="inactive" ? <p className={quiet}>Check the catalog item and unit before counting.</p>
            : <>
              <p className={quiet}>{r.status==="count" ? "Count only what is currently in storage." :
                r.changes.length ? "Recent movements agree with the saved balance." : "No storage entries this week."}</p>
              <button type="button" aria-expanded={selected===r.key} disabled={locked}
                aria-label={(selected===r.key ? "Close" : "Check stock")+" · "+label}
                className={action} onClick={()=>{setSelected(selected===r.key ? "" : r.key); setReview(""); setMessage("");}}>
                {selected===r.key ? "Close" : "Check stock"}
              </button>
              {selected===r.key && <StockForm key={r.balance?.revision ?? 0} crop={r.crop} unit={r.unit}
                balance={r.balance} simulate={practice ? simulate : undefined} lock={setLocked} />}
            </>}
          </article>;
        })}
        {rows.length>stockLimit && <button type="button" className={action} onClick={()=>setStockLimit(stockLimit+12)}>Show more crops</button>}
        {!practice && <Link href="/admin/growing?section=produce" prefetch={false} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold underline">Produce inventory &amp; recent activity</Link>}
      </section>
    </div>
  </main>;
}
