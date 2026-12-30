"use client";

import Link from "next/link";
import {lazy,Suspense,useState} from "react";
import {ArrowUpRight,Compass,Leaf,Sprout,Users} from "lucide-react";
import {defaults,example,expansion,workload} from "@/lib/farm-plan/capacity";
import {fmt,type Dashboard} from "@/lib/farm-plan/answers";
import {control,card,button} from "./style";

const Crew=lazy(()=>import("./Crew"));
const Expansion=lazy(()=>import("./Expansion"));
const Assistant=lazy(()=>import("./Assistant"));
const tabs=[["Succession",Sprout],["Crew",Users],["Expansion",Leaf],["Ask the farm",Compass]] as const;
type Section=typeof tabs[number][0];

export default function FarmPlan({data,practice=false}:{data:Dashboard;practice?:boolean}){
  const [active,setActive]=useState<Section>("Succession");
  const [estimates,setEstimates]=useState(false);
  const [model,setModel]=useState(()=>defaults(data.work));
  const [scenario,setScenario]=useState(example);
  const [chosen,setChosen]=useState("");
  const [unit,setUnit]=useState("lb");
  const [limit,setLimit]=useState(10);
  const plan=estimates?data.estimated:data.confirmed;
  const rates=data.confirmed?.rates??[];
  const crop=chosen!=="" ? rates[Number(chosen)]:undefined;
  const scaled=expansion({...scenario,rate:crop?.rate??scenario.rate});
  const capacity=data.work?workload(data.today,data.work,model):null;
  const day=data.today;
  const guide=practice?"/about/phase-8?view=field":"/admin/field-guide";
  const checks=practice?"/about/phase-8?view=counts":"/admin/reconciliation";
  const stock=practice?"/about/phase-8?view=supplies":"/admin/supplies";
  const links=[[guide,"Field map","Measure rows"],[checks,"Yield & stock","Check counts"],[stock,"Supplies","Review orders"]];
  return <main id="main" className="mx-auto max-w-5xl space-y-4 px-4 pb-28 pt-5 text-sm text-stone-900 [overflow-wrap:anywhere] sm:px-6">
    <header className="rounded-3xl bg-farm-green-dark p-5 text-white sm:p-7">
      <div className="flex flex-wrap justify-between gap-2 text-xs font-medium text-white/85">
        <span className="uppercase tracking-widest">Press Farm · {day}</span>
        {!practice&&<Link className="underline" prefetch={false} href="/admin/growing">Back to Growing</Link>}
      </div>
      <h1 className="mt-3 font-display text-3xl sm:text-4xl">Farm outlook</h1>
      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/25 pt-4">
        {[[plan?.rows,"Measured rows"],[capacity?.[0].tasks,"Tasks this week"],[data.low?.length,"Low stock flags"]].map(([n,title])=>
          <div key={title}><div className="text-2xl font-semibold tabular-nums">{n??"—"}</div>
            <div className="mt-1 text-xs text-white/85">{title}</div></div>)}
      </div>
    </header>
    {!practice&&<div className="grid gap-2 sm:grid-cols-3">{links.map(([href,label,note])=>
      <Link key={href} href={href} prefetch={false} className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3 text-farm-green-dark">
        <div><strong>{label}</strong><div className="text-xs text-stone-600">{note}</div></div><ArrowUpRight size={17} aria-hidden/></Link>)}</div>}
    {(data.low===null||data.seedIssue||!plan||!data.work)&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-950">
      Some records could not load. Refresh before relying on totals. Missing figures are shown as dashes.</p>}
    <nav aria-label="Outlook tools" className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-200/80 p-1 sm:grid-cols-4">
      {tabs.map(([name,Icon])=><button key={name} aria-pressed={active===name} type="button"
        onClick={()=>setActive(name)} className={"flex min-h-12 items-center justify-center gap-1 rounded-xl px-1 font-semibold "+
          (active===name?"bg-white text-farm-green-dark shadow-sm":"text-stone-700")}><Icon size={16} aria-hidden/>{name}</button>)}
    </nav>
    {(active==="Succession"||active==="Ask the farm")&&<label className="block font-medium">Demand basis
      <select className={control+" sm:max-w-md"} value={estimates?"estimate":"confirmed"}
        onChange={e=>{setEstimates(e.target.value==="estimate");setLimit(10);}}>
        <option value="confirmed">Confirmed orders only</option><option value="estimate">Orders plus estimates</option>
      </select></label>}
    {active==="Succession"&&plan&&<>
      <section className={card}>
        <h2 className="font-display text-xl">Repeat plantings · 12 weeks</h2>
        <p>Use the smallest recurring shortage for each pack. Confirmed runs get row space first in this scenario. Only approved runs reserve rows. Check final row assignments in the calendar.</p>
        {!estimates && (data.estimated?.skipped??0)>plan.skipped&&<p className="text-stone-600">Some past orders are incomplete. History-based suggestions are paused.</p>}
        {!!plan.skipped&&<p role="alert" className="text-amber-950">{plan.skipped} order lines need review. Repeat suggestions are paused.</p>}
        {(!plan.rows||!!plan.unresolved)&&<p className="rounded-xl bg-amber-50 p-3 text-amber-950">
          {!plan.rows?"No measured rows yet.":plan.unresolved+" planting locations need review."}{" "}
          <Link className="font-semibold underline" href={guide} prefetch={false}>Check the field map</Link></p>}
        {!plan.rotations.length&&<p className="text-stone-600">No repeat runs could be sized. Check the gaps below for missing supply or one-time needs.</p>}
        {!!plan.blocked&&<p>{plan.blocked} repeat gaps lack a usable sow date, growing time or yield rate. <Link href={checks} prefetch={false} className="underline">Review yields</Link></p>}
        {plan.rotations.map(r=><article key={r.key+"/"+r.week} className="space-y-2 border-t border-stone-200 pt-4">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="text-lg font-bold">{r.name}</h3>
            <span className="text-xs font-bold uppercase tracking-wider text-farm-green-dark">{r.fromForecast?"Includes estimates":"Ordered"}</span></div>
          <p><strong>{fmt(r.target)} {r.unit.toUpperCase()} per week</strong> · {r.weeks} weeks · {r.runs} sowings</p>
          <p>Sow from {r.sow} · First harvest {r.first}</p>
          {r.checkDate&&<p className="text-amber-900">Check the first delivery date. Part of the weekly harvest may arrive later.</p>}
          <p>{r.feet} {r.trays?"trays":"row ft"} across all sowings · {r.room}</p>
          {r.extension&&<p className="text-amber-900">{r.extension}</p>}
          {!!r.holds.length&&<details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Suggested rows</summary>
            <ul className="space-y-1">{r.holds.map(h=><li key={h}>{h}</li>)}</ul></details>}
          {practice ? <div className="space-y-2">
            {!estimates&&r.usable&&<Link prefetch={false} href="/about/phase-8?view=schedule"
              className={button+" inline-flex items-center"}>Practice scheduling</Link>}
            <p className="text-xs text-stone-600">Practice only. No calendar reservations.</p>
          </div> :
          <Link prefetch={false} className={button+" inline-flex items-center"}
            href={"/admin/planning?run="+encodeURIComponent(r.key)+"&week="+r.week+"&basis="+(estimates?"estimate":"confirmed")+"&start="+data.today}>
            Review in planting schedule</Link>}
        </article>)}
      </section>
      <section className={card}>
        <div className="flex items-center justify-between"><h2 className="font-display text-xl">Weekly gaps</h2><strong>{plan.gaps.length}</strong></div>
        <p>Each pack uses its own unit. Check supply when a harvest has no reliable quantity.</p>
        {plan.gaps.slice(0,limit).map((g,i)=><div key={i} className="border-t border-stone-100 pt-3">
          <div className="flex flex-wrap justify-between gap-1"><strong>{g.name} · {g.unit.toUpperCase()}</strong>
            <span className="font-semibold text-amber-900">{g.amount===null?"Check supply":fmt(g.amount)+" "+g.unit.toUpperCase()+" short"}</span></div>
          <p className="text-stone-600">{g.by} · {fmt(g.booked)} ordered{g.reason?" · "+g.reason:""}</p></div>)}
        {plan.gaps.length>limit&&<button className={button} onClick={()=>setLimit(limit+20)}>Show more gaps</button>}
        {!practice&&<Link href="/admin/planning" className="block py-3 font-semibold text-farm-green underline" prefetch={false}>Open full planning calendar</Link>}
      </section>
    </>}
    <Suspense fallback={<p role="status">Opening {active}…</p>}>
      {active==="Crew"&&data.work&&<Crew work={data.work} model={model} setModel={setModel} results={capacity} practice={practice}/>}
      {active==="Expansion"&&<Expansion value={scenario} setValue={setScenario} crop={chosen} setCrop={setChosen} unit={unit} setUnit={setUnit} rates={rates} result={scaled}/>}
      {active==="Ask the farm"&&<Assistant data={data} plan={plan} scale={scaled} crew={capacity} practice={practice}
        unit={crop?.unit??unit} assumption={crop?.name??"a trial yield"}/>}
    </Suspense>
  </main>;
}
