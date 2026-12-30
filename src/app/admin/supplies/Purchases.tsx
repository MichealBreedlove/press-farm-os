"use client";

import { useState } from "react";
import { packetCsv, packetTerms, purchaseSchedule, type BuyLine, type PacketTerms, type VendorBook } from "@/lib/operations/seed-purchases";
import { onHandText, type SeedOrderLine } from "@/lib/planting-calendar/seed-order";
import { SowingBreakdown } from "./SowingPrep";

const button="min-h-11 text-sm font-semibold text-farm-green-dark underline";
const input="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2 py-2 text-base font-normal";
const money=(cents:number)=>(cents/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
const units=(n:number)=>n.toLocaleString("en-US")+(n===1?" packet":" packets");

function PacketEditor({order,practice,onSaved,onClose}:{
  order:BuyLine; practice:boolean; onSaved:(terms:PacketTerms)=>void; onClose:()=>void;
}){
  const [vendor,setVendor]=useState(order.terms?.vendor??"");
  const [seeds,setSeeds]=useState(String(order.terms?.seeds??""));
  const [days,setDays]=useState(String(order.terms?.days??""));
  const [price,setPrice]=useState(order.terms?.cents==null?"":(order.terms.cents/100).toFixed(2));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function save(){
    if(busy) return;
    const terms=packetTerms({
      vendor,seeds:/^\d+$/.test(seeds)?Number(seeds):null,days:/^\d+$/.test(days)?Number(days):null,
      cents:price===""?null:/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(price)?Math.round(Number(price)*100):NaN,
    });
    if(!terms){
      setError("Use a whole packet size, 0 to 365 calendar days and an optional dollar price with up to two decimals.");
      return;
    }
    if(practice){onSaved(terms);return;}
    setBusy(true);
    setError("");
    try {
      const result=await fetch("/api/admin/operations/seed-packets",{
        method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({itemId:order.itemId,variety:order.variety,terms,previous:order.terms}),
      });
      const data=await result.json();
      const saved=packetTerms(data?.terms);
      if(!result.ok || !saved) throw new Error(data?.error || "Reload and check packet details before retrying.");
      onSaved(saved);
    } catch(e) {
      setError(e instanceof Error ? e.message : "Reload and verify packet details.");
      setBusy(false);
    }
  }
  return <fieldset className="mt-1 min-w-0 space-y-2 rounded-xl bg-stone-50 p-3 text-sm" disabled={busy}>
    <legend className="font-semibold">{order.label}</legend>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label>Seeds per packet
        <input type="text" inputMode="numeric" value={seeds} className={input} onChange={e=>setSeeds(e.target.value)}/>
      </label>
      <label>Delivery lead time (days)
        <input type="text" inputMode="numeric" value={days} className={input} onChange={e=>setDays(e.target.value)}/>
      </label>
      <label>Supplier (optional)
        <input type="text" maxLength={100} className={input} value={vendor} onChange={e=>setVendor(e.target.value)}/>
      </label>
      <label>USD per packet (optional)
        <input type="text" inputMode="decimal" className={input} value={price} onChange={e=>setPrice(e.target.value)}/>
      </label>
    </div>
    <p>Use calendar days, including time to receive and prepare the seed. Confirm current packet details with the supplier.</p>
    {error && <p role="alert" className="font-semibold text-amber-900">{error}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" onClick={save} className="min-h-11 rounded-xl bg-farm-green-dark px-3 font-semibold text-white">
        {busy?"Saving…":practice?"Try packet details":"Save packet details"}
      </button>
      <button type="button" className={button} onClick={onClose}>Cancel</button>
    </div>
  </fieldset>;
}

export default function Purchases({lines,initial,today,practice}:{
  lines:SeedOrderLine[]; initial:VendorBook|null; today:string; practice:boolean;
}) {
  const [book,setBook]=useState(initial);
  const [editing,setEditing]=useState<string|null>(null);
  const [notice,setNotice]=useState("");
  const {orders,review}=purchaseSchedule(lines,book??{});
  const due=orders.filter(o=>o.schedule[0] && o.schedule[0].by<=today && o.first>=today).length;
  function download(){
    const url=URL.createObjectURL(new Blob(["\uFEFF",packetCsv(orders,today)],{type:"text/csv;charset=utf-8"}));
    const anchor=document.createElement("a");
    anchor.href=url;
    anchor.download="seed-packets-"+today+".csv";
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  if(!orders.length) return null;
  return <section aria-label="Seed purchases" className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm [overflow-wrap:anywhere]">
    <h3 className="text-lg font-semibold">Seed purchases</h3>
    <div className="space-y-1 rounded-xl bg-farm-cream p-3 text-farm-green-dark">
      <strong>{due} due now · {orders.filter(o=>!o.terms).length} missing packet details · {review} to verify</strong>
      <p>Uses planned sowings and remaining seed after reservations. Verify pending deliveries and spare seed before buying. No orders are placed here.</p>
      {!!review && <p>Uncertain seed use, lot matches and quantities stay off the packet schedule.</p>}
      {practice && <p>Preview only. Reload to reset any changes.</p>}
    </div>
    {book===null && <p role="alert">Could not load packet details. Reload before checking quantities and dates.</p>}
    {notice && <p role="status" className="font-semibold text-farm-green-dark">{notice}</p>}
    <ul className="divide-y divide-stone-200">
      {orders.map(o=>{
        const soon=o.schedule[0];
        return <li key={o.key} className="break-inside-avoid py-3">
          <div className="flex flex-wrap justify-between gap-2">
            <h4 className="font-semibold">{o.label}</h4>
            <span className="rounded-lg bg-stone-100 px-2 py-1 font-semibold">Order {o.short.toLocaleString("en-US")} seeds</span>
          </div>
          <p>{o.line.seedsNeeded.toLocaleString("en-US")} seeds needed · {onHandText(o.line.onHand)} available</p>
          <p>First uncovered sowing · {o.first}</p>
          <SowingBreakdown rows={o.line.sowings}/>
          {o.first<today && <p className="font-semibold text-amber-900">Confirm the past sowing and seed use before buying.</p>}
          {o.terms && soon && <>
            <p className={"mt-1 font-semibold "+(soon.by<=today?"text-amber-900":"text-farm-green-dark")}>
              Order by {soon.by} · {units(soon.packets)}
            </p>
            {soon.by<today && o.first>=today && <p className="text-amber-900">Lead time has passed. Confirm delivery before this sowing.</p>}
            <p>{o.terms.vendor && o.terms.vendor+" · "}{o.terms.seeds} seeds per packet · {o.terms.days} days lead time</p>
            <p>Plan total · {units(o.packets)}{o.cost!==null && " · "+money(o.cost)+" before tax and delivery"}</p>
            {o.schedule.length>1 && <details>
              <summary className="min-h-11 cursor-pointer py-3 font-semibold underline">All packet deadlines</summary>
              {o.schedule.map(n=><p key={n.date}>{n.by} · {units(n.packets)} for {n.date} · {n.remainder} seeds left after sowing</p>)}
            </details>}
          </>}
          {editing===o.key ?
            <PacketEditor order={o} practice={practice} onClose={()=>setEditing(null)} onSaved={terms=>{
              setBook(prev=>({...prev,[o.key]:terms}));
              setNotice(o.label+(practice?" · Preview updated":" · Packet details saved"));
              setEditing(null);
            }}/> :
            <button type="button" disabled={editing!==null || !book} className={button+" print:hidden disabled:opacity-50"}
              onClick={()=>{setEditing(o.key);setNotice("");}}>
              {o.terms?"Edit packet details":"Enter packet details"}
            </button>}
        </li>;
      })}
    </ul>
    {!!orders.length && book && <button disabled={editing!==null} type="button" onClick={download}
      className="min-h-11 rounded-xl bg-farm-green-dark px-3 font-semibold text-white print:hidden">Packet schedule CSV</button>}
  </section>;
}
