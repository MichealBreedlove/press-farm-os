"use client";

import { useMemo, useState } from "react";
import { addDays } from "@/lib/forecasting/dates";
import { isIsoDate, plantingLabel } from "@/lib/planting-calendar/compute";
import { feetPerRow, feetText } from "@/lib/planting-calendar/layout";
import type { FieldGuideData } from "@/lib/operations/field-guide";
import { filters, pickingWindow, rowAtlas, type AtlasRow } from "@/lib/operations/row-atlas";
import { card,control } from "@/app/admin/farm-plan/style";

const chip="min-h-11 rounded-xl border px-3 py-2 font-semibold";
const inactive=chip+" border-stone-300 bg-white text-farm-green-dark";
const active=chip+" border-farm-green-dark bg-farm-green-dark text-white";
const format=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const dateLabel=(d:string)=>format.format(new Date(d+"T12:00:00Z"));
const categories=Object.keys(filters) as (keyof typeof filters)[];

function RowDetail({r,day,jump,journal}:{r:AtlasRow;day:string;jump:(d:string)=>void;journal?:()=>void}) {
  return <div className="mt-2 space-y-3 rounded-xl border border-farm-green/30 p-3" role="region" aria-label={r.name+" bookings"}>
    <h4 className="font-bold">{r.name} · {dateLabel(day)}</h4>
    {r.over && <p role="alert" className="text-red-800">Recorded bookings exceed the measured row length.</p>}
    {!r.current.length && <p>No booking recorded for this date.</p>}
    {r.free!==null && r.free>0 && <p>{feetText(r.free)} ft free on this date{r.next.length?" · next booking "+dateLabel(r.next[0].starts!):""}. Check the full growing period before sowing.</p>}
    {journal && <button className={inactive} onClick={journal}>Check rotation and soil</button>}
    {r.current.concat(r.next).map(f=>{
      const pick=pickingWindow(f,day);
      const crop=plantingLabel(f.crop);
      return <div key={f.crop.id} className="space-y-1 border-t border-stone-200 pt-2">
        <p className="font-semibold">{crop} · {feetPerRow(f.crop)?feetPerRow(f.crop)+" ft":"Whole row"}</p>
        <p>{f.starts?dateLabel(f.starts):"Start unconfirmed"} to {f.ends?dateLabel(f.ends):"pull date unconfirmed"}</p>
        {pick && <p>Harvest · {dateLabel(pick.first)}{pick.through!==pick.first?" – "+dateLabel(pick.through):""}</p>}
        <div className="flex flex-wrap gap-2">
          {f.starts && f.starts>day && <button className={inactive} onClick={()=>jump(f.starts!)}>Go to planting</button>}
          {pick && pick.date>day && <button className={inactive} onClick={()=>jump(pick.date)}>Go to harvest</button>}
          {f.ends && f.ends>day && <button className={inactive} onClick={()=>jump(addDays(f.ends!,1))}>After pull</button>}
        </div>
      </div>;
    })}
  </div>;
}

export default function RowMap({data,registered,onJournal}:{data:FieldGuideData;registered?:Set<string>;onJournal?:(row:AtlasRow)=>void}) {
  const [day,setDay]=useState(data.today);
  const [area,setArea]=useState("");
  const [search,setSearch]=useState("");
  const [selected,setSelected]=useState("");
  const [category,setCategory]=useState<keyof typeof filters>("All rows");
  const map=useMemo(()=>rowAtlas(data,day),[data,day]);
  const scope=map.areas.some(a=>a.name===area)?area:"";
  const query=search.trim().toLowerCase();
  const visible=map.areas.filter(a=>!scope||scope===a.name).map(a=>({...a,
    rows:a.rows.filter(r=>filters[category](r) && r.keywords.includes(query)),
  })).filter(a=>a.rows.length);
  function jump(date:string) {
    if (!isIsoDate(date)) return;
    setDay(date);
    setCategory("All rows");
    setSearch("");
  }
  return <section className="min-w-0 space-y-3" aria-label="Row map">
    <div className="rounded-2xl bg-farm-green-dark p-4 text-white sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl">Row map</h2>
        <span className="text-sm">{dateLabel(day)}</span>
      </div>
      <div className="my-3 grid grid-cols-3 gap-2 tabular-nums" aria-live="polite">
        {([["Measured",map.total],["Occupied",map.occupied],["Free",map.free]] as const).map(([name,n])=>
          <div key={name}><p className="text-xs">{name}</p><b className="text-lg sm:text-2xl">{feetText(n)} ft</b></div>)}
      </div>
      {map.total>0 && <div className="mb-2 flex h-2 overflow-hidden rounded-full bg-amber-300" aria-hidden="true">
        <span className="bg-emerald-400" style={{width:100*map.occupied/map.total+"%"}}/>
        <span className="bg-white" style={{width:100*map.free/map.total+"%"}}/>
      </div>}
      <p className="text-xs">All measured rows · {map.check>0.01?feetText(map.check)+" ft need review · ":""}Free space reflects bookings for this day only. Check the ground before sowing.</p>
    </div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-3">
      <label className="min-w-0">Map date
        <input type="date" className={control} value={day} onChange={e=>{if(isIsoDate(e.target.value)) setDay(e.target.value);}}/>
      </label>
      <label className="min-w-0">Map area
        <select className={control} value={scope} onChange={e=>{setArea(e.target.value);setSelected("");}}>
          <option value="">All areas</option>
          {map.areas.map(a=><option key={a.name} value={a.name}>{a.name}</option>)}
        </select>
      </label>
      <label className="min-w-0">Find a crop or row
        <input type="search" className={control} placeholder="Crop or row" value={search}
          onChange={e=>{setSearch(e.target.value);setSelected("");}}/>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      {([["Today",0],["+7 days",7],["+28 days",28]] as const).map(([title,offset])=>
        <button className={inactive} key={title} onClick={()=>{const next=offset?addDays(day,offset):data.today;if (isIsoDate(next)) setDay(next);}}>{title}</button>)}
    </div>
    <div role="group" aria-label="Row status" className="flex flex-wrap gap-2">
      {categories.map(title=><button key={title} className={category===title?active:inactive} aria-pressed={category===title}
        onClick={()=>setCategory(title)}>{title}</button>)}
    </div>
    <p className="text-xs text-stone-700">Each strip shows the share of one row booked. Select a row for crop dates and harvest windows. Check rows with missing dates or lengths before use.</p>
    {map.review.length>0 && <details className="rounded-xl bg-amber-50 px-3 text-amber-950">
      <summary className="cursor-pointer py-3 font-semibold">{map.review.length} plantings outside the numbered map</summary>
      <ul className="pb-3">{map.review.map(p=><li key={p.id}>{plantingLabel(p)} · {p.location_rows || "Review location"}</li>)}</ul>
    </details>}
    {!visible.length && <p role="status">{map.rows.length?"No matching rows. Try a different crop or date.":"Measure the rows to show them here."}</p>}
    <div className="grid min-w-0 items-start gap-3 md:grid-cols-2">
      {visible.map(a=><section key={a.name} className={card} aria-label={a.name}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xl text-farm-green-dark">{a.name}</h3>
          <span className="text-xs">{a.rows.length} shown</span>
        </div>
        {a.corn && <p>These lanes have separate numbers and are excluded from regular row footage.</p>}
        {a.rows.map(r=>{
          const open=r.id===selected;
          return <div className="min-w-0" key={r.id}>
            <button aria-label={r.name+" · "+r.label} aria-expanded={open} onClick={()=>setSelected(open?"":r.id)}
              className={"block min-h-14 w-full min-w-0 rounded-xl border p-3 text-left "+
                (open?"border-farm-green ring-2 ring-farm-green ":"border-transparent ")+
                (r.over?"bg-red-50":r.picking?"bg-teal-50":r.occupied?"bg-farm-green-light":r.next.length?"bg-amber-50":"bg-stone-50")}>
              <span className="flex flex-wrap justify-between gap-1 text-xs">
                <b>Row {r.row}{r.feet?" · "+feetText(r.feet)+" ft":""}</b>
                <span>{r.review?r.over?"Check space":!r.feet?"Length unknown":"Check dates":r.free?feetText(r.free)+" ft free":"Full"}</span>
              </span>
              <span className="my-1 block font-semibold">{r.label}</span>
              {r.occupied && <span className="block text-xs">{r.status}{r.feet?" · "+feetText(r.used)+" ft booked":""}</span>}
              {r.feet && <span aria-hidden="true" className="my-2 block h-2 overflow-hidden rounded-full bg-black/10">
                <span className={"block h-full rounded-full "+(r.over?"bg-red-700":"bg-farm-green")}
                  style={{width:Math.min(100,r.used/r.feet*100)+"%"}}/>
              </span>}
              {r.next.length>0 && <span className="block text-xs">Next booking · {dateLabel(r.next[0].starts!)}</span>}
              {r.pick && <span className="block text-xs font-semibold text-teal-900">{r.picking?"Harvest window open":"Next harvest · "+dateLabel(r.pick.date)} · {r.pick.crop}</span>}
            </button>
            {open && <RowDetail r={r} day={day} jump={jump} journal={onJournal && registered?.has(r.id)?()=>onJournal(r):undefined}/>}
          </div>;
        })}
      </section>)}
    </div>
  </section>;
}
