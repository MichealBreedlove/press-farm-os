"use client";

import { useMemo, useState } from "react";
import { isIsoDate } from "@/lib/planting-calendar/compute";
import { plantFamilyLabel, PLANT_FAMILIES } from "@/lib/planting-calendar/growing";
import { ROTATION_DAYS } from "@/lib/planting-calendar/rotation";
import type { FieldGuideData } from "@/lib/operations/field-guide";
import { indexGround, journalLane, readSoil, rotationCheck, type GroundData, type SoilEntry } from "@/lib/operations/field-journal";
import { button, control } from "../farm-plan/style";

function Metric({entries,field,title}:{entries:SoilEntry[];field:"ph"|"organic";title:string}) {
  const current=entries.find(e=>e[field]!==null);
  const prior=current && entries.find(e=>e.day<current.day && e[field]!==null);
  const unit=field==="ph"?"":"%";
  return <div className="rounded-xl bg-stone-100 p-3">
    <p className="text-sm font-semibold">{title}</p>
    {current?<><p className="text-2xl tabular-nums">{current[field]}{unit}</p>
      <p className="text-xs">{current.day}</p>
      {prior && <p className="mt-2 text-xs">Previous {prior[field]}{unit} · {prior.day}</p>}</>:
      <p className="mt-1 text-sm">No reading</p>}
  </div>;
}

function rowName(id:string) {
  const [quadrant,kind,row]=id.split("-");
  return "Q"+quadrant+" · "+(kind==="corn"?"Corn Field ":"Row ")+row;
}

function Observations({entries,unmapped=false}:{entries:SoilEntry[];unmapped?:boolean}) {
  return <ol aria-label={unmapped?"Unmapped soil observations":"Soil observations"}
    className="max-h-64 divide-y divide-stone-200 overflow-auto">
    {entries.map(e=><li key={e.id} className="py-2">
      {unmapped && <p className="font-semibold">{rowName(e.row)}</p>}
      <b>{e.day}</b>{e.ph!==null && " · pH "+e.ph}{e.organic!==null && " · "+e.organic+"% organic matter"}
      {e.notes && <p className="whitespace-pre-wrap">{e.notes}</p>}</li>)}
  </ol>;
}

type Draft={id:string;row:string;day:string;ph:string;organic:string;notes:string};
const value=(s:string)=>s===""?null:/^\d+(?:\.\d{1,2})?$/.test(s)?Number(s):NaN;
const familyName=(key:string|null)=>plantFamilyLabel(key)??"Family unknown";

export default function GroundJournal({data,journal,practice,focus}:{data:FieldGuideData;journal:GroundData;
  practice:boolean;focus?:{id:string}}) {
  const [added,setAdded]=useState<SoilEntry[]>([]);
  const indexed=useMemo(()=>indexGround(data,{...journal,entries:[...added,...journal.entries]}),[data,journal,added]);
  const [selection,setSelection]=useState({row:focus?.id??"",focus});
  const [family,setFamily]=useState("");
  const [when,setWhen]=useState(data.today);
  const [draft,setDraft]=useState<Draft|null>(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const requested=selection.focus===focus?selection.row:focus?.id;
  const lane=journalLane(indexed.lanes,requested,draft?.row);
  const archive=indexed.unmapped.length>0 && <details className="rounded-xl border border-stone-200 px-3">
    <summary className="cursor-pointer py-3 font-semibold">Soil observations outside the current map ({indexed.unmapped.length})</summary>
    <p>These readings remain under their original row numbers. This history is read-only.</p>
    <Observations entries={indexed.unmapped} unmapped/>
  </details>;
  if (!lane) return <section aria-label="Rotation and soil" className="space-y-3 text-sm [overflow-wrap:anywhere]">
    {draft ? <div className="space-y-2 rounded-xl bg-amber-50 p-3">
      <p role="alert">{rowName(draft.row)} is no longer on the map. Copy your draft before cancelling it.</p>
      <p>{draft.day} · pH {draft.ph||"—"} · Organic matter (%) {draft.organic||"—"}</p>
      <p className="whitespace-pre-wrap">{draft.notes}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <button disabled={busy} className={button} onClick={()=>{setDraft(null);setError("");}}>Cancel observation</button>
    </div> : <p>No numbered rows on the saved map. Check field measurements first.</p>}
    {archive}
  </section>;
  const crops=indexed.byRow.get(lane.id)??[];
  const entries=indexed.entries.get(lane.id)??[];
  const ready=family && isIsoDate(when) && when>=data.today;
  const {repeats,conflicts,incomplete}=rotationCheck(crops,family,ready?when:data.today);
  const proposed=draft?readSoil({...draft,ph:value(draft.ph),organic:value(draft.organic)},data.today):null;

  async function save(entry:SoilEntry) {
    if (busy || entry.row!==lane?.id) return;
    setBusy(true);setError("");
    try {
      if (!practice) {
        const response=await fetch("/api/admin/operations/soil",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(entry),signal:AbortSignal.timeout(15000)});
        const result=await response.json().catch(()=>null);
        if (!response.ok || response.redirected || JSON.stringify(result?.entry)!==JSON.stringify(entry))
          throw new Error(result?.error || "Could not verify the observation. Check the history before trying again.");
      }
      setAdded(old=>[entry,...old.filter(e=>e.id!==entry.id)]);
      setDraft(null);setSelection({row:entry.row,focus});
      setNotice(entry.row);
    } catch (e) {
      setError(e instanceof Error && e.name==="Error" ? e.message : "Check the history or retry the same entry.");
    } finally { setBusy(false); }
  }

  return <section aria-label="Rotation and soil" className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="min-w-0 font-semibold">Ground row
        <select className={control} disabled={!!draft} value={lane.id} onChange={e=>{setNotice("");setSelection({row:e.target.value,focus});}}>
          {indexed.lanes.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </label>
      <label className="min-w-0 font-semibold">Next crop family
        <select className={control} value={family} onChange={e=>setFamily(e.target.value)}>
          <option value="">Choose a family</option>
          {PLANT_FAMILIES.filter(f=>f.key!=="other").map(f=><option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
      </label>
      <label className="min-w-0 font-semibold">Next field date
        <input className={control} type="date" min={data.today} value={when} onChange={e=>setWhen(e.target.value)}/>
      </label>
    </div>
    <p>Use the day the crop enters the ground. Check for a repeat within {ROTATION_DAYS} clear days of a family’s last pull, even with another crop in between.</p>
    {family && !ready && <p role="alert">Choose today or a later field date.</p>}
    {ready && <div role="status" className="space-y-1 rounded-xl bg-farm-cream p-3 text-farm-green-dark">
      <p className="font-semibold">{!crops.length?"No crop history recorded":repeats.length?
        "Family repeat · "+repeats.map(p=>p.name+" (pull "+p.end+")").join(", "):"No confirmed repeat in the dated records"}</p>
      {!!conflicts.length && <p>Check space and clearance for {conflicts.map(p=>p.name).join(", ")}.</p>}
      {!!incomplete.length && <p>Verify dates, family or completion for {incomplete.map(p=>p.name).join(", ")}.</p>}
      {!!indexed.unplaced && <p>{indexed.unplaced} crop records have incomplete row locations.</p>}
      <p className="text-xs">Check field conditions and all bookings before planting. This review reserves no space.</p>
    </div>}
    <details className="rounded-xl border border-stone-200 px-3">
      <summary className="cursor-pointer py-3 font-semibold">Crop history and plans ({crops.length})</summary>
      <ol className="max-h-60 divide-y divide-stone-200 overflow-auto">{crops.map(c=><li key={c.id} className="py-2">
        <strong>{c.name}</strong> · {familyName(c.family)} · {c.status==="terminated"?"finished":c.status??"status unknown"}
        <p>{c.start??"Start unknown"} – {c.end??"pull unconfirmed"}</p></li>)}</ol>
    </details>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
      <h3 className="text-lg font-semibold">Soil · {lane.label}</h3>
      {!draft && <button className={button} onClick={()=>{
        setNotice("");setError("");setDraft({id:crypto.randomUUID(),row:lane.id,day:data.today,ph:"",organic:"",notes:""});
      }}>Add observation</button>}
    </div>
    {notice===lane.id && <p role="status" className="text-farm-green-dark">
      {(practice?"Practice observation added to ":"Observation saved for ")+lane.label+"."}</p>}
    {draft && requested && requested!==draft.row && <p className="font-semibold text-amber-900">Finish or cancel this observation before switching rows.</p>}
    {draft && <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl bg-farm-cream p-3">
      <legend className="font-semibold">New observation · {lane.label}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="min-w-0">Sample date<input type="date" min="1900-01-01" max={data.today} className={control}
          value={draft.day} onChange={e=>setDraft({...draft,day:e.target.value})}/></label>
        <label className="min-w-0">Measured pH<input inputMode="decimal" placeholder="0–14" className={control}
          value={draft.ph} onChange={e=>setDraft({...draft,ph:e.target.value})}/></label>
        <label className="min-w-0">Organic matter (%)<input inputMode="decimal" placeholder="0–100" className={control}
          value={draft.organic} onChange={e=>setDraft({...draft,organic:e.target.value})}/></label>
      </div>
      <label className="block">Field notes<textarea className={control} rows={2} maxLength={400} value={draft.notes}
        placeholder="Test method, depth, drainage, amendments or lab reference" onChange={e=>setDraft({...draft,notes:e.target.value})}/></label>
      <p>Enter a reading to two decimal places or a note. Leave unmeasured values blank. Each save adds to the history.</p>
      {!proposed && (draft.ph!=="" || draft.organic!=="" || draft.notes.trim()!=="") &&
        <p role="alert" className="text-amber-900">Check the sample date, pH (0–14) and organic matter (0–100%). Use today or an earlier date.</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={!proposed || busy} className={button} onClick={()=>proposed && void save(proposed)}>{busy?"Saving…":"Save observation"}</button>
        <button className="min-h-11 px-3 font-semibold underline" onClick={()=>{setDraft(null);setError("");}}>Cancel observation</button>
      </div>
      {error && <p role="alert" className="text-red-800">{error}</p>}
    </fieldset>}
    <div className="grid grid-cols-2 gap-2">
      <Metric entries={entries} field="ph" title="Soil pH"/>
      <Metric entries={entries} field="organic" title="Organic matter"/>
    </div>
    {!!entries.length && <>
      <p className="text-xs text-stone-700">Compare readings from similar depths and test methods.</p>
      <Observations entries={entries}/>
    </>}
    {archive}
  </section>;
}
