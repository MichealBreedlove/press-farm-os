import Link from "next/link";
import DayPlanner from "./DayPlanner";
import type {CrewWork} from "@/lib/farm-plan/staffing";
import {defaults,groups,type Assumptions,type workload} from "@/lib/farm-plan/capacity";
import {fmt} from "@/lib/farm-plan/answers";
import {card,button,control} from "./style";
export default function Crew({work,model,setModel,results,practice,today,setWork,simulate}:{
  today:string; setWork:(next:CrewWork)=>void;simulate:boolean;
  work:CrewWork;model:Assumptions;setModel:(next:Assumptions)=>void;results:ReturnType<typeof workload>;practice:boolean;
}){
  return <>
    <section className={card}>
      <h2 className="font-display text-xl">Four-week workload</h2>
      <p>Open work by deadline. Overdue tasks count in week one. Each assignee needs the full task time. A job open to anyone counts once.</p>
      <p className="text-stone-600">Estimate for scheduled work only. Later stages ({work.deferred}), snoozed jobs and unscheduled work are excluded. All hours and durations are adjustable assumptions.</p>
      <details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Edit crew hours and task times</summary>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {work.people.map(p=><label className="min-w-0" key={p.id}>{p.name} · hours/week
            <input type="number" min="0" max="168" step="any" className={control} value={Number.isFinite(model.hours[p.id])?model.hours[p.id]:""}
              onChange={e=>setModel({...model,hours:{...model.hours,[p.id]:e.target.valueAsNumber}})}/></label>)}
          <label className="min-w-0">Extra worker hours/week
            <input type="number" min="1" max="168" className={control} value={model.standardWeek||""}
              onChange={e=>setModel({...model,standardWeek:e.target.valueAsNumber})}/></label>
          {groups.map(g=><label className="min-w-0" key={g}>{g} · minutes
            <input type="number" min="1" max="1440" className={control} value={model.minutes[g]||""}
              onChange={e=>setModel({...model,minutes:{...model.minutes,[g]:e.target.valueAsNumber}})}/></label>)}
        </div>
        <button className={button+" mt-4"} onClick={()=>setModel(defaults(work))}>Reset assumptions</button>
      </details>
      {!results&&<p role="alert">Check weekly hours from 0 to 168 and positive job minutes up to 1,440. An extra worker must have available hours.</p>}
    </section>
    {work.slots && <DayPlanner work={work} model={model} today={today} setWork={setWork} simulate={simulate}/>}
    <div className="grid gap-3 md:grid-cols-2">
      {results?.map((w,i)=><article key={w.start} className={card}>
        <h3 className="font-semibold">Week {i+1} · {w.start} – {w.end}</h3>
        <p className="font-display text-2xl">{fmt(w.need)} h <span className="text-base text-stone-600">of {fmt(w.available)} h available</span></p>
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-stone-100"><div className={"h-full rounded-full "+(w.short?"bg-amber-600":"bg-farm-green")} style={{width:Math.min(100,w.need/Math.max(w.available,0.001)*100)+"%"}}/></div>
        <p>{w.tasks} tasks · {w.overdue} overdue · {fmt(w.unassigned)} h unassigned</p>
        {w.short>0&&<p className="rounded-xl bg-amber-50 p-3 text-amber-950">{fmt(w.short)} h short · {w.extra} extra {w.extra===1?"worker":"workers"} at {model.standardWeek} h/week</p>}
        {w.missing>0&&<p className="text-amber-900">{fmt(w.missing)} hours need an active assignee.</p>}
        {w.people.map(p=><div key={p.id} className="flex flex-wrap justify-between gap-1 border-t border-stone-100 pt-2">
          <span>{p.name}</span><span className={p.need>p.available?"font-semibold text-red-800":""}>{fmt(p.need)} / {fmt(p.available)} h{p.need>p.available?" · Over capacity":""}</span>
        </div>)}
      </article>)}
    </div>
    {!practice&&<Link prefetch={false} href="/admin/growing?section=operations&panel=crew" className="inline-flex min-h-11 items-center font-semibold text-farm-green underline">Review assignments →</Link>}
  </>;
}
