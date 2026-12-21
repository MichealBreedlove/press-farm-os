"use client";

import { useState } from "react";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";
import { DEMO_DATE, DEMO_KITCHENS, DEMO_BASE, DEMO_ADD_ON, demoCanSend, demoHarvest, demoOrderCount, demoReceiving, demoToggle, demoSources, emptyDemoState } from "@/lib/training-simulation";
import { receivingDifference, receivingProgress } from "@/lib/receiver-lines";

export function SimulationClient() {
  const [state,setState] = useState(emptyDemoState);
  const [openOnly,setOpenOnly] = useState(false);
  const [lang,setLang] = useState<"en"|"es">("en");
  const [step,setStep] = useState<"orders"|"harvest"|"receiving">("orders");
  const [kitchen,setKitchen] = useState<string>(DEMO_KITCHENS[0].id);
  const [verified,setVerified] = useState<Record<string,boolean>>({});
  const [closed,setClosed] = useState<string[]>([]);
  const [unverifiedOnly,setUnverifiedOnly] = useState(false);
  const aggregate = demoHarvest(state);
  const receiving = demoReceiving(state,kitchen,verified).lines;
  const progress = receivingProgress(receiving);
  const reset = () => {
    setState(emptyDemoState());setStep("orders");setVerified({});setClosed([]);setKitchen(DEMO_KITCHENS[0].id);setOpenOnly(false);setUnverifiedOnly(false);
  };
  const changeStep = (value: typeof step) => {setStep(value);window.scrollTo({top:0,behavior:"instant"});};
  const sent = step === "receiving";
  return (
    <main className="pb-24 max-w-3xl mx-auto">
      <header className="page-header"><h1 className="page-title">Training simulation</h1></header>
      <div className="px-4 py-5 space-y-5">
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
          <h2 className="text-lg font-bold">Practice only — fictional orders</h2>
          <p className="text-sm mt-1">Nothing on this page saves to Press Farm, sends email, or changes restaurant orders. Refreshing resets practice progress.</p>
          <button type="button" onClick={reset} className="mt-3 min-h-[44px] px-3 rounded-lg border border-amber-700 text-sm font-semibold">Reset simulation</button>
        </section>
        <nav aria-label="Training steps" className="grid grid-cols-3 gap-2">
          {([{id:"orders",label:"1. Orders"},{id:"harvest",label:"2. Harvest"},{id:"receiving",label:"3. Receiving"}] as const).map(s=>
            <button key={s.id} type="button" disabled={s.id==="receiving"&&!demoCanSend(state)} aria-current={step===s.id?"step":undefined} onClick={()=>changeStep(s.id)} className={`min-h-[48px] rounded-lg border text-sm font-semibold disabled:opacity-40 ${step===s.id?"bg-farm-green text-white":"bg-white text-farm-dark"}`}>{s.label}</button>)}
        </nav>
        {step==="orders" && <>
          <section className="card p-4 space-y-3">
            <h2 className="text-xl font-bold">Delivery day: {DEMO_DATE}</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[["Orders",demoOrderCount()],["Kitchens",DEMO_KITCHENS.length],["Order lines",aggregate.totalLines]].map(([label,n])=><div key={label} className="rounded-lg bg-farm-cream p-3"><p className="text-2xl font-bold">{n}</p><p className="text-xs">{label}</p></div>)}
            </div>
            {DEMO_KITCHENS.map(k=><p key={k.id} className="flex justify-between border-b border-farm-dark/10 py-2"><strong>{k.name}</strong><span>30 items</span></p>)}
            <p className="text-sm text-farm-muted">Events has two separate event submissions for this delivery day. They are packed together for Events, without increasing the delivery-day count.</p>
          </section>
          <section className="card p-4 space-y-3">
            <h2 className="text-lg font-semibold">Two chefs, one PRESS order</h2>
            <p className="text-sm">Fictional Chef A requests {DEMO_BASE} lbs of Sungold tomatoes. Chef B adds {DEMO_ADD_ON} lbs.</p>
            <p className="text-lg font-bold text-farm-green">PRESS needs {DEMO_BASE+DEMO_ADD_ON} lbs — neither contribution lost.</p>
            <p className="text-sm text-farm-muted">This is the expected merged result, not a live submission to the ordering API.</p>
          </section>
          <button type="button" onClick={()=>changeStep("harvest")} className="w-full min-h-[48px] rounded-xl bg-farm-green text-white font-bold">Start harvesting →</button>
        </>}
        {step==="harvest" && <>
          <div className="flex justify-between items-center gap-3"><h2 className="text-lg font-semibold">Harvest the delivery</h2><div role="group" aria-label="Language" className="flex gap-1">{(["en","es"] as const).map(l=><button key={l} type="button" aria-pressed={lang===l} className={`min-h-[44px] px-3 rounded-lg border ${lang===l?"bg-farm-green text-white":"bg-white"}`} onClick={()=>setLang(l)}>{l.toUpperCase()}</button>)}</div></div>
          <WorkspaceGuide kind="harvest" lang={lang}/>
          <section className="card p-4 space-y-3">
            <h2 className="font-semibold">Practice shortages and extras</h2>
            <label className="flex items-start gap-3 min-h-[44px]"><input type="checkbox" className="w-5 h-5 mt-1" checked={state.shortage} onChange={e=>{const checked=e.target.checked;setVerified({});setClosed([]);setState(s=>({...s,shortage:checked,picked:{...s.picked,"demo-press-0":false}}))}}/><span><strong>PRESS: 2 lbs short of Sungold tomatoes.</strong><br/><span className="text-sm text-farm-muted">9 lbs ordered, 7 lbs available.</span></span></label>
            <label className="flex items-start gap-3 min-h-[44px]"><input type="checkbox" className="w-5 h-5 mt-1" checked={state.extra} onChange={e=>{const checked=e.target.checked;setVerified({});setClosed([]);setState(s=>({...s,extra:checked}))}}/><span><strong>PRESS Bar: add 3 extra bunches of mint.</strong><br/><span className="text-sm text-farm-muted">The extra stays with that kitchen.</span></span></label>
          </section>
          <HarvestGrid lang={lang} restaurants={aggregate.restaurantsInPlay} categories={aggregate.categories} containers={aggregate.containers} sources={demoSources(lang)} openOnly={openOnly} onOpenOnlyChange={setOpenOnly} onToggleRow={(row,next)=>{setVerified({});setClosed([]);setState(s=>demoToggle(s,row,next))}}/>
          <section className="sticky bottom-20 bg-white shadow-lg border rounded-xl p-4 space-y-2">
            <p className="font-semibold" role="status">{aggregate.resolvedLines} / {aggregate.totalLines} portions accounted for</p>
            <button disabled={!demoCanSend(state)} type="button" onClick={()=>changeStep("receiving")} className="w-full min-h-[48px] rounded-xl bg-farm-green text-white font-bold disabled:opacity-40">Practice sending to receiving →</button>
            {!demoCanSend(state)&&<p className="text-xs text-farm-muted">Finish checking every item or record the sample shortage.</p>}
          </section>
        </>}
        {sent && <>
          <p className="rounded-lg bg-farm-cream p-3 text-sm">Choose a kitchen, compare the fictional ordered and delivered quantities, then check each item and sign off. This is local practice, not the live receiving portal.</p>
          <section className="card p-4 space-y-3">
            <h2 className="text-lg font-semibold">Check in each kitchen</h2>
            <div className="grid grid-cols-2 gap-2">{DEMO_KITCHENS.map(k=>{
              const p=receivingProgress(demoReceiving(state,k.id,verified).lines);
              return <button key={k.id} type="button" aria-pressed={kitchen===k.id} onClick={()=>{setKitchen(k.id);setUnverifiedOnly(false)}} className={`rounded-lg border p-3 text-left min-h-[60px] ${kitchen===k.id?"border-farm-green bg-farm-green/10":"bg-white"}`}><strong>{k.name}</strong><span className="text-xs block">{closed.includes(k.id)?"Signed off":p.remaining+" to verify"}</span></button>
            })}</div>
            {closed.length===4&&<p role="status" className="p-3 bg-farm-green/10 text-farm-green font-bold">Practice complete — all four kitchens signed off.</p>}
          </section>
          <section className="card p-4 space-y-3">
            <h2 className="text-lg font-bold">{DEMO_KITCHENS.find(k=>k.id===kitchen)?.name}</h2>
            <p role="status">{progress.checked} / {progress.total} checked</p>
            <label className="flex gap-2 items-center min-h-[44px]"><input type="checkbox" checked={unverifiedOnly} onChange={e=>setUnverifiedOnly(e.target.checked)}/> Show only unverified</label>
            {receiving.filter(l=>!unverifiedOnly||!l.receivedAt).map(l=>{
              const diff=receivingDifference(l);
              return <label key={l.dbId} className="flex items-center gap-3 border-t border-farm-dark/10 py-3 min-h-[60px]"><input type="checkbox" className="w-6 h-6 shrink-0" checked={Boolean(l.receivedAt)} disabled={closed.includes(kitchen)} onChange={e=>{const checked=e.target.checked;setVerified(v=>({...v,[l.dbId]:checked}))}}/><span className="flex-1"><strong className="block">{l.item.name}</strong><span className="text-sm">Ordered {l.ordered} · Delivered {l.delivered} {l.unit}</span>{diff!==0&&<span className={`block text-sm font-semibold ${diff<0?"text-red-800":"text-farm-green"}`}>{Math.abs(diff)} {l.unit} {diff<0?"short":"extra"}</span>}</span></label>
            })}
            <button type="button" disabled={progress.remaining>0||closed.includes(kitchen)} onClick={()=>setClosed(v=>[...v,kitchen])} className="w-full rounded-xl min-h-[48px] bg-farm-green text-white font-bold disabled:opacity-40">{closed.includes(kitchen)?"Signed off":"Practice close out"}</button>
            {progress.remaining>0&&<p className="text-xs text-farm-muted">Verify every item before signing off in this exercise.</p>}
          </section>
        </>}
      </div>
    </main>
  );
}
