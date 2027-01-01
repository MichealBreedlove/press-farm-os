"use client";

import {useState} from "react";
import Link from "next/link";
import {fmt,performanceCsv,type PerformanceReport} from "@/lib/reports/performance";
const tile="rounded-2xl border border-black/5 bg-white p-4 sm:p-5";
const chip="inline-flex min-h-11 items-center justify-center rounded-xl border border-stone-300 px-3 text-sm font-semibold";
const groups=["Crops","Labor & tasks","Waste"] as const;
const delta=(now:number,before?:number)=>before==null?"No earlier entry":Math.abs(now-before)<0.0000005?"No change":
  (now>before?"+":"")+fmt(now-before)+" vs prior";
type Group=typeof groups[number];

export default function Performance({report,sample}:{report:PerformanceReport;sample?:(n:"7"|"28")=>void}){
  const [group,setGroup]=useState<Group>("Crops");
  const [filter,setFilter]=useState("");
  const {current:c,prior:p,span}=report;
  const units=[...new Set([...c.output,...p.output].map(r=>r.unit))].sort();
  const unit=units.includes(filter)?filter:units[0];
  const output=c.output.filter(r=>r.unit===unit);
  const missed=c.jobs.reduce((n,t)=>n+t.missed,0);
  function download(){
    const a=document.createElement("a");
    a.download=(sample?"sample-":"")+"farm-performance-"+c.end+".csv";
    const url=URL.createObjectURL(new Blob(["\ufeff",performanceCsv(report)],{type:"text/csv;charset=utf-8"}));
    a.href=url;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]" aria-label="Farm performance">
    <header className="space-y-3 rounded-3xl bg-farm-green-dark p-5 text-white">
      <h1 className="font-display text-3xl">Farm performance</h1>
      <p>{c.start} – {c.end} · {span} completed days<br/>Compared with {p.start} – {p.end} · Pacific</p>
      <div className="flex flex-wrap gap-2">{(["7","28"] as const).map(n=>{
        const cls=chip+(span===n?" bg-white text-farm-green-dark":" text-white");
        return sample?<button key={n} className={cls} aria-pressed={span===n} onClick={()=>sample(n)}>{n} days</button>:
          <Link prefetch={false} key={n} className={cls} aria-current={span===n?"page":undefined}
            href={"/admin/reports?section=performance&days="+n}>{n} days</Link>;
      })}<button className={chip} type="button" onClick={download}>Export comparison</button></div>
    </header>
    <div className="grid grid-cols-2 gap-2">
      <div className={tile}><strong className="block text-2xl text-farm-green-dark">{fmt(c.hours)}</strong>Labor hours
        <p className="text-xs text-stone-600">{c.hours==null?"Check shift logs":delta(c.hours,p.hours??undefined)}</p></div>
      <div className={tile}><strong className="block text-2xl text-amber-900">{missed}</strong>Missed task deadlines
        <p className="text-xs text-stone-600">{missed?c.jobs[0].kind+" had "+c.jobs[0].missed+" missed":c.jobs.length?"All due work on time":"No tasks due"}</p></div>
    </div>
    <div aria-label="Performance views" role="group" className="flex flex-wrap gap-2">{groups.map(g=>
      <button className={chip+(g===group?" bg-farm-green-dark text-white":" bg-white")} key={g} aria-pressed={g===group} onClick={()=>setGroup(g)}>{g}</button>)}</div>
    {group==="Crops"&&<section className={tile+" space-y-3"}>
      <h2 className="font-display text-xl">Measured harvest per row foot</h2>
      <p>Ranked within each unit. Each planting contributes its recorded length times the number of rows, counted once per period even when picked several times. These figures cover only plantings with measured harvests in each period.</p>
      {units.length>0&&<label className="block font-semibold">Harvest unit
        <select value={unit} onChange={e=>setFilter(e.target.value)} className="ml-2 min-h-11 max-w-full rounded-lg border bg-white px-2 text-base">
          {units.map(u=><option key={u}>{u}</option>)}</select></label>}
      {output.map(r=>{
        const before=p.output.find(x=>x.id===r.id);
        return <article key={r.id} className="border-t border-stone-200 pt-3">
          <div className="flex flex-wrap justify-between gap-2"><strong>{r.name}</strong>
            <b className="text-farm-green-dark">{r.perFoot==null?"Check bed feet":fmt(r.perFoot)+" "+unit+"/ft"}</b></div>
          <p>{fmt(r.quantity)} {unit} · {fmt(r.feet)} row ft · {r.entries} measured</p>
          <p className="text-stone-600">{r.perFoot!=null&&before?.perFoot!=null?delta(r.perFoot,before.perFoot)+" ("+unit+"/ft)":"No comparable earlier rate"}</p>
          {r.perFoot!=null&&<div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full bg-farm-green-dark" style={{width:(100*r.perFoot/(output[0].perFoot||1))+"%"}}/></div>}
        </article>;
      })}
      {!output.length&&<p>No measured harvest in this unit for the current period.</p>}
      <p className="rounded-xl bg-farm-cream p-3">{c.excluded} estimated or incomplete entries excluded · {p.excluded} in the previous period.</p>
      {!sample&&<Link href="/admin/growing?section=forecasts" prefetch={false} className="block min-h-11 py-3 font-semibold underline">Review crop forecasts</Link>}
    </section>}
    {group==="Labor & tasks"&&<section className={tile+" space-y-3"}>
      <h2 className="font-display text-xl">Where work fell behind</h2>
      <p>Grouped by task due date. A missed deadline means the task had no recorded completion by the end of its due day. Logged hours cover the whole farm.</p>
      {c.jobs.map(r=><div key={r.kind} className="border-t pt-3">
        <strong className="capitalize">{r.kind}</strong>
        <p>{r.missed} of {r.due} missed · {r.unfinished} unfinished at close</p>
        <p className="text-stone-600">{delta(r.missed,p.jobs.find(x=>x.kind===r.kind)?.missed)}</p></div>)}
      {!c.jobs.length&&<p>No tasks due.</p>}
      {c.invalidHours>0&&<p role="alert">Check {c.invalidHours} incomplete shifts before using daily hours.</p>}
      <h3 className="font-semibold">Highest logged hours by day</h3>
      {c.labor.slice(0,5).map(d=><p key={d.day}>{d.day} · {fmt(d.hours)} h</p>)}
      {!c.labor.length&&<p>No recorded hours.</p>}
      {!sample&&<Link className="block min-h-11 py-3 font-semibold underline" href="/admin/growing?section=outlook" prefetch={false}>Review crew capacity</Link>}
    </section>}
    {group==="Waste"&&<section className={tile+" space-y-3"}>
      <h2 className="font-display text-xl">Recorded stock waste</h2>
      <p>Only movements logged as waste. Compare each unit separately. Missing records cannot establish zero loss.</p>
      {c.invalidWaste>0&&<p role="alert">{c.invalidWaste} incomplete entries excluded.</p>}
      {c.waste.map(w=><article className="border-t pt-3" key={w.id}>
        <strong>{w.name} · {fmt(w.quantity)} {w.unit}</strong>
        <p>{delta(w.quantity,p.waste.find(x=>x.id===w.id)?.quantity)}</p></article>)}
      {!c.waste.length&&<p>No waste entries this period.</p>}
      {!sample&&<Link className="block min-h-11 py-3 font-semibold underline" href="/admin/growing?section=produce" prefetch={false}>Review produce stock</Link>}
    </section>}
  </section>;
}
