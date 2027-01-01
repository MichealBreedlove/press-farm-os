import Link from "next/link";
import {daysBetween} from "@/lib/forecasting/dates";
import type {Rotation} from "@/lib/farm-plan/outlook";
import {fmt} from "@/lib/farm-plan/answers";
import {button} from "./style";

export default function SuccessionCard({plan,today,estimates,practice,rehearse}:{
  plan:Rotation;today:string;estimates:boolean;practice:boolean;rehearse?:(r:Rotation)=>void;
}){
  const r=plan.alternative??plan;
  const days=daysBetween(today,r.sow);
  const link="/admin/growing?section=planning&run="+encodeURIComponent(plan.key)+"&week="+plan.week+"&basis="+
    (estimates?"estimate":"confirmed")+"&start="+today+(plan.alternative?"&option=fit":"");
  const ready=r.usable || r.trays;
  return <article className="space-y-2 border-t border-stone-200 pt-4">
    <div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-bold">{r.name}</h3>
      <span className="text-xs font-bold uppercase tracking-wider text-farm-green-dark">{r.fromForecast?"Includes estimates":"Ordered"}</span></div>
    {plan.alternative&&<div className="space-y-1 rounded-xl bg-amber-50 p-3 text-amber-950">
      <p><b>Smaller run suggested</b> · {plan.room}.</p>
      <p>Original gap · {fmt(plan.target)} {plan.unit.toUpperCase()} per week for {plan.weeks} weeks.</p>
      {r.weeks<plan.weeks&&<p>Check the {plan.weeks-r.weeks} uncovered {plan.weeks-r.weeks===1?"week":"weeks"} with the kitchens.</p>}
      {r.target<plan.target&&<p>At least {fmt(plan.target-r.target)} {plan.unit.toUpperCase()} per week still needed during this run.</p>}
    </div>}
    <p><strong>{fmt(r.target)} {r.unit.toUpperCase()} per week</strong> · {r.weeks} weeks · {r.runs} {r.runs===1?"sowing":"sowings"}</p>
    <p className="flex flex-wrap items-center gap-2">
      {ready&&<span className={"rounded-lg px-2 py-1 font-semibold "+(days<4?"bg-amber-100 text-amber-950":"bg-farm-green-light text-farm-green-dark")}>
        {days===0?"Sow today":days===1?"Sow tomorrow":"Sow in "+days+" days"}
      </span>}Sow from {r.sow} · First harvest {r.first}
    </p>
    {r.checkDate&&<p className="text-amber-900">Check the first delivery date. Part of the weekly harvest may arrive later.</p>}
    <p>{r.feet} {r.trays?"trays":"row ft"} across all sowings · {r.room}</p>
    {r.extension&&<p className="text-amber-900">{r.extension}</p>}
    {!!r.holds.length&&<details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Suggested rows</summary>
      <ul className="space-y-1">{r.holds.map(h=><li key={h}>{h}</li>)}</ul></details>}
    {ready&&!!r.dates?.length&&<details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Sowing deadlines</summary>
      <ol className="divide-y divide-stone-200">{r.dates.map(d=><li className="py-2" key={d.sow}>
        <strong>{d.sow} · {d.amount} {r.trays?"trays":"row ft"}</strong>
        <p>{d.plantOut&&"Plant out "+d.plantOut+" · "}First {r.trays?"cut":"harvest"} {d.harvest}
          {!r.trays&&" · Pull "+d.through}</p>
      </li>)}</ol></details>}
    {practice ? <div className="space-y-2">
      {rehearse ? ready&&<button type="button" className={button} onClick={()=>rehearse(r)}>Review suggested run</button> :
       !estimates&&plan.usable&&<Link prefetch={false} href="/about/phase-8?view=schedule"
        className={button+" inline-flex items-center"}>Practice scheduling</Link>}
      <p className="text-xs text-stone-600">Practice only. No calendar reservations.</p>
    </div> :
      <Link prefetch={false} className={button+" inline-flex items-center"} href={link}>
        {ready?"Review in planting schedule":"Adjust manually"}</Link>}
  </article>;
}
