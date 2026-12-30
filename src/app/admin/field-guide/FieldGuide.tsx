"use client";

import Link from "next/link";
import GroundJournal from "./GroundJournal";
import type { GroundData } from "@/lib/operations/field-journal";
import { useMemo, useRef, useState } from "react";
import RowMap from "./RowMap";
import { groundLanes } from "@/lib/operations/field-journal";
import { feetText, type FieldLayout } from "@/lib/planting-calendar/layout";
import { readMeasurements, serializeMeasurements, survey,
  type FieldGuideData, type Measurements } from "@/lib/operations/field-guide";

const card = "min-w-0 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const primary = "min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white disabled:opacity-50";
const secondary = "min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 font-semibold text-farm-green-dark";
const input = "input-field min-h-11 min-w-0 w-full";
const numbers = (d:Measurements)=>Object.keys(d).map(Number);
const total = (layout:FieldLayout)=>Object.values(layout.quadrants).reduce((s,q)=>s+q.rows*(q.rowFeet ?? 0),0);

export default function FieldGuide({ initial,practice=false,journal }:{initial:FieldGuideData; practice?:boolean;journal?:GroundData|null}) {
  const history=useRef<HTMLDetailsElement>(null);
  const [focus,setFocus]=useState<{id:string}>();
  const [data,setData]=useState(initial);
  const current=useMemo(()=>survey(data),[data]);
  const [draft,setDraft]=useState(current.draft);
  const [editing,setEditing]=useState(()=>!readMeasurements(current.draft,current.required));
  const [review,setReview]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const registered=useMemo(()=>new Set(groundLanes(data).map(l=>l.id)),[data]);
  const planned=readMeasurements(draft,current.required);
  const extra=Array.from({length:20},(_,i)=>i+1).find(n=>!draft[n]);

  function edit(q:number,field:"rows"|"rowFeet",value:string) {
    setDraft({...draft,[q]:{...draft[q], [field]:value}});
    setError("");
  }

  async function save() {
    if (busy || !planned || !review) return;
    const value=serializeMeasurements(data,planned);
    if (!value) { setError("Check these measurements against the saved layout."); return; }
    setBusy(true);
    setError("");
    try {
      if (!practice) {
        const res=await fetch("/api/settings/field-layout",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({expected:data.setting,layout:planned}),signal:AbortSignal.timeout(15000)});
        const result=await res.json().catch(()=>null);
        if (!res.ok || res.redirected || result?.value!==value)
          throw new Error(result?.error || "Could not confirm this change. Refresh to check the saved layout.");
      }
      setData({...data,setting:{value}});
      setEditing(false);
      setReview(false);
      setNotice(practice?"Practice measurements saved. Reload to reset.":"Measurements saved to the planting calendar.");
    } catch (err) {
      setError(err instanceof Error && err.name==="Error" ? err.message : "Check the saved measurements before retrying. Your entries are still here.");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-24 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-widest text-farm-green-dark">Planting calendar</p>
      <h1 className="font-display text-3xl">Field guide</h1>
      <p>Measure the field and check what is booked for each row.</p>
      {practice ? <p className="text-amber-900">Practice only. Changes reset on reload.</p> :
        <nav className="flex flex-wrap gap-x-5 font-semibold text-farm-green-dark underline">
          <Link href="/admin/crop-plan" className="inline-flex min-h-11 items-center">Planting calendar</Link>
          <Link href="/admin/growing?section=planning" className="inline-flex min-h-11 items-center">Farm planning</Link>
        </nav>}
    </header>

    <section className={card} aria-label="Field measurements">
      <h2 className="font-display text-xl">Field measurements</h2>
      {notice && <p role="status" className="font-semibold text-farm-green-dark">{notice}</p>}
      {current.invalid ? <p role="alert">The saved layout could not be read safely. Check the calendar before changing it.</p> :
      !editing && current.saved ? <div className="flex flex-wrap items-center justify-between gap-3">
        <p><strong className="text-xl tabular-nums">{feetText(total(current.saved))} ft</strong> of measured regular rows
          {!readMeasurements(current.draft,current.required) && " · Incomplete survey"}</p>
        <button className={secondary} onClick={()=>{ setDraft(current.draft); setEditing(true); setNotice(""); }}>Edit measurements</button>
      </div> : review && planned ? <>
        <p className="font-semibold">Review {feetText(total(planned))} ft of regular rows</p>
        <ul className="divide-y divide-stone-100">{Object.entries(planned.quadrants).map(([q,v])=>
          <li key={q} className="flex flex-wrap justify-between gap-1 py-2"><b>Q{q}</b>
            <span>{v.rows} rows × {v.rowFeet} ft</span><strong>{feetText(v.rows*v.rowFeet!)} ft</strong></li>)}</ul>
        <p>Saving changes the row lengths used for scheduling and yield estimates. Existing bookings stay in place.</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={()=>void save()}>{busy?"Saving…":"Save measurements"}</button>
          <button className={secondary} disabled={busy} onClick={()=>{setReview(false);setError("");}}>Back to edit</button>
        </div>
      </> : <>
        <p>Count the numbered rows in each quadrant. Measure the plantable length of a row in feet. For uneven lengths, use the shortest usable row. Count Corn Field separately.</p>
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          {numbers(draft).map(q=>{
            const min=current.required[q];
            const remove=()=>{const next={...draft}; delete next[q]; setDraft(next);};
            return <fieldset key={q} className="min-w-0 rounded-xl bg-stone-50 p-3">
              <legend className="font-semibold text-farm-green-dark">Quadrant {q}</legend>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0">Row count
                  <input aria-label={"Row count in Q"+q} className={input} inputMode="numeric" maxLength={2}
                    placeholder="1–60" value={draft[q].rows} onChange={e=>edit(q,"rows",e.target.value)} />
                </label>
                <label className="min-w-0">Feet per row
                  <input aria-label={"Feet per row in Q"+q} className={input} inputMode="decimal" maxLength={5}
                    placeholder="0.1–500" value={draft[q].rowFeet} onChange={e=>edit(q,"rowFeet",e.target.value)} />
                </label>
              </div>
              {min?.rows>0 && <p className="mt-2 text-xs text-stone-700">Bookings reach row {min.rows}{min.rowFeet>0?" and use up to "+feetText(min.rowFeet)+" ft per planting":""}.</p>}
              {!min && <button className="min-h-11 text-farm-green-dark underline" onClick={remove}>Remove new quadrant {q}</button>}
            </fieldset>;
          })}
        </div>
        <p className="text-xs text-stone-700">Enter 1–60 rows per quadrant and 0.1–500 feet to one decimal place. Keep all booked rows and their recorded lengths.</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={!planned} onClick={()=>{setReview(true);setError("");}}>Review measurements</button>
          {extra && <button className={secondary} onClick={()=>setDraft({...draft,[extra]:{rows:"",rowFeet:""}})}>Add Q{extra}</button>}
          {current.saved && <button className={secondary} onClick={()=>{setDraft(current.draft);setEditing(false);setError("");}}>Cancel</button>}
        </div>
      </>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
    </section>

    {journal===null && <p role="alert">Could not verify soil and rotation history. Reload before recording observations.</p>}
    {journal && <details className={card} ref={history}>
      <summary className="cursor-pointer py-2 font-display text-xl">Rotation and soil</summary>
      <GroundJournal data={data} journal={journal} practice={practice} focus={focus}/>
    </details>}

    <RowMap data={data} registered={registered} onJournal={journal ? r=>{
      setFocus({id:r.id});
      if (history.current) { history.current.open=true; history.current.scrollIntoView({block:"start"}); }
    } : undefined}/>
  </main>;
}
