"use client";

import { useMemo, useState } from "react";
import type { GreenhouseBatch, GreenhouseRack, TraySpaces } from "@/lib/planting-calendar/greenhouse";
import { shelfOutlook, shelfPlan } from "@/lib/operations/shelves";
import { isIsoDate } from "@/lib/planting-calendar/compute";

const button="min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold text-farm-green-dark";
export default function ShelfPlan({batches,racks,microgreens,todayIso}:{
  batches:GreenhouseBatch[]; racks:GreenhouseRack[]; microgreens:TraySpaces|null; todayIso:string;
}) {
  const [chosen,setChosen]=useState(todayIso);
  const outlook=useMemo(()=>shelfOutlook(racks,batches,microgreens,todayIso),[racks,batches,microgreens,todayIso]);
  const first=outlook.find(day=>day.over>0);
  const date=isIsoDate(chosen) && chosen>=todayIso && chosen<=outlook[41].date ? chosen : todayIso;
  const plan=useMemo(()=>shelfPlan(racks,batches,microgreens,date),[racks,batches,microgreens,date]);
  const active=plan.shelves.filter(s=>s.stage!=="Equipment");
  const shortages=outlook.filter(d=>d.over>0).length;
  const unverified=outlook.filter(d=>d.unknown).length;
  if (!racks.length) return null;
  return <section aria-label="Shelf plan" className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm [overflow-wrap:anywhere]">
    <div>
      <h3 className="text-lg font-semibold">Shelf plan</h3>
      <p className="text-stone-700">Suggested placements for all calendar starts. Check the actual shelves before moving trays.</p>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 font-semibold">Shelf date
        <input type="date" min={todayIso} max={outlook[41].date} value={chosen} onChange={e=>setChosen(e.target.value)}
          className="mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-lg border border-stone-300 px-2 text-base font-normal"/>
      </label>
      <button type="button" onClick={()=>setChosen(todayIso)} className={button}>Today</button>
      {first && <button type="button" onClick={()=>setChosen(first.date)} className={button}>First shortage · {first.date}</button>}
    </div>
    {date!==chosen && <p role="alert" className="text-amber-900">Choose a date from {todayIso} through {outlook[41].date}. Showing today.</p>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" aria-live="polite">
      {([
        ["Under lights",plan.room.lit-plan.free.lit,plan.room.lit],
        ["Sprouting shelves",plan.room.dark-plan.free.dark,plan.room.dark],
        ["Ready to harvest",microgreens?.holding===undefined?null:plan.room.holding-plan.free.holding,plan.room.holding],
      ] as const).map(([label,used,total])=><div key={label} className="rounded-xl bg-farm-cream p-3 text-farm-green-dark">
        <p>{label}</p>
        <strong className="text-lg">{used===null?"Check count":used+" of "+total+" placed"}</strong>
        {used!==null && total>0 && <div className="mt-2 h-2 rounded-full bg-stone-200">
          <div className="h-2 rounded-full bg-farm-green" style={{width:100*used/total+"%"}}/>
        </div>}
      </div>)}
    </div>
    {!microgreens && <p role="alert" className="font-semibold text-amber-900">Microgreen counts unavailable. The plan only covers known starts.</p>}
    {!!plan.pending.length && <div role="status" className="rounded-xl bg-amber-50 p-3 text-amber-950">
      <strong>Needs more space on {date}</strong>
      <ul>{plan.pending.map((p,i)=><li key={i}>{p.stage} · {p.count} more {p.count===1?"space":"spaces"} · {p.label}</li>)}</ul>
    </div>}
    {!!plan.unknown.length && <p className="font-semibold text-amber-900">Check quantities and dates · {plan.unknown.join(", ")}. Verify before using available space.</p>}
    {!!plan.potsOutside && <p>{plan.potsOutside} pots outside</p>}
    <p className="text-stone-700">Next 42 days · {shortages} days over growing capacity{unverified>0?" · "+unverified+" days with incomplete counts or dates":""}. Current microgreen counts stay reserved through this projection. Check future batches separately.</p>
    <details className="rounded-xl border border-stone-200 px-3">
      <summary className="cursor-pointer py-3 font-semibold">View shelves · {active.length} usable</summary>
      <p className="pb-2 text-stone-600">Read from the bottom up. Sprouting trays can use spare lighted space. Equipment and holding racks stay separate.</p>
      {racks.map((r,i)=><div key={i} className="border-t border-stone-200 py-2">
        <strong>Rack {i+1}{r.use==="spare"?" · Reserved for equipment":""}</strong>
        {active.filter(s=>s.rack===i+1).map(s=><div key={s.tier} className="mt-2 border-l-2 border-farm-green pl-2">
          <p className="font-medium">Shelf {s.tier} · {s.stage} · {s.free} of {s.capacity} {plan.unknown.length || !microgreens ? "unallocated · verify" : "free"}</p>
          {s.items.map((p,j)=><p key={j}>{p.count} × {p.label}</p>)}
        </div>)}
      </div>)}
    </details>
  </section>;
}
