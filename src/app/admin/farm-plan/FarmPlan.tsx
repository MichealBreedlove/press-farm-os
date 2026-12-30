"use client";

import Link from "next/link";
import {lazy,Suspense,useState} from "react";
import {ArrowUpRight,Compass,Leaf,Sprout,Users} from "lucide-react";
import {defaults,example,expansion,workload} from "@/lib/farm-plan/capacity";
import {fmt,type Dashboard} from "@/lib/farm-plan/answers";
import SuccessionCard from "./SuccessionCard";
import type {Rotation} from "@/lib/farm-plan/outlook";
import {control,card,button} from "./style";

const Crew=lazy(()=>import("./Crew"));
const Expansion=lazy(()=>import("./Expansion"));
const Assistant=lazy(()=>import("./Assistant"));
const tabs=[["Succession",Sprout],["Crew",Users],["Expansion",Leaf],["Ask the farm",Compass]] as const;
type Section=typeof tabs[number][0];

export default function FarmPlan({data,practice=false,rehearse,simulate=false}:{data:Dashboard;practice?:boolean;simulate?:boolean;rehearse?:(r:Rotation)=>void}){
  const [active,setActive]=useState<Section>("Succession");
  const [estimates,setEstimates]=useState(false);
  const [work,setWork]=useState(data.work);
  const [model,setModel]=useState(()=>defaults(data.work));
  const [scenario,setScenario]=useState(example);
  const [chosen,setChosen]=useState("");
  const [unit,setUnit]=useState("lb");
  const [limit,setLimit]=useState(10);
  const plan=estimates?data.estimated:data.confirmed;
  const runs=plan?.rotations.map(p=>p.alternative??p).filter(r=>r.usable)??[];
  const proposed=runs.reduce((n,r)=>n+r.runs,0);
  const smaller=plan?.rotations.filter(p=>p.alternative).length??0;
  const rates=data.confirmed?.rates??[];
  const crop=chosen!=="" ? rates[Number(chosen)]:undefined;
  const scaled=expansion({...scenario,rate:crop?.rate??scenario.rate});
  const capacity=work?workload(data.today,work,model):null;
  const day=data.today;
  const guide=practice?"/about/phase-8?view=field":"/admin/field-guide";
  const checks=practice?"/about/phase-8?view=counts":"/admin/reconciliation";
  const stock=practice?"/about/phase-8?view=supplies":"/admin/supplies";
  const links=[[guide,"Field map","Measure rows"],[checks,"Yield & stock","Check counts"],[stock,"Supplies","Review orders"],
    ["/admin/operations/irrigation","Irrigation","Check moisture"],["/admin/crop-plan?view=greenhouse","Greenhouse","Check shelves"],
    ["/admin/reports/weekly","Weekly report","Closed weeks"]];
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
        <p>Confirmed demand gets first use of measured space. If the full run cannot fit, the planner checks shorter runs and smaller amounts. Only approval reserves rows.</p>
        {!!runs.length&&<p className="rounded-xl bg-farm-cream p-3 font-semibold text-farm-green-dark">
          {proposed} proposed field {proposed===1?"sowing":"sowings"}{smaller>0&&" · "+smaller+(smaller===1?" smaller run":" smaller runs")}
        </p>}
        {!estimates && (data.estimated?.skipped??0)>plan.skipped&&<p className="text-stone-600">Some past orders are incomplete. History-based suggestions are paused.</p>}
        {!!plan.skipped&&<p role="alert" className="text-amber-950">{plan.skipped} order lines need review. Repeat suggestions are paused.</p>}
        {(!plan.rows||!!plan.unresolved)&&<p className="rounded-xl bg-amber-50 p-3 text-amber-950">
          {!plan.rows?"No measured rows yet.":plan.unresolved+" planting locations need review."}{" "}
          <Link className="font-semibold underline" href={guide} prefetch={false}>Check the field map</Link></p>}
        {!plan.rotations.length&&<p className="text-stone-600">No repeat runs could be sized. Check the gaps below for missing supply or one-time needs.</p>}
        {!!plan.blocked&&<p>{plan.blocked} repeat gaps lack a usable sow date, growing time or yield rate. <Link href={checks} prefetch={false} className="underline">Review yields</Link></p>}
        {plan.rotations.map(r=><SuccessionCard key={r.key+"/"+r.week} plan={r} today={day} estimates={estimates}
          practice={practice} rehearse={rehearse}/>)}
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
      {active==="Crew"&&work&&<Crew work={work} model={model} setModel={setModel} results={capacity} practice={practice}
        today={day} setWork={setWork} simulate={practice||simulate}/>}
      {active==="Expansion"&&<Expansion value={scenario} setValue={setScenario} crop={chosen} setCrop={setChosen} unit={unit} setUnit={setUnit} rates={rates} result={scaled}/>}
      {active==="Ask the farm"&&<Assistant data={data} plan={plan} scale={scaled} crew={capacity} practice={practice}
        unit={crop?.unit??unit} assumption={crop?.name??"a trial yield"}/>}
    </Suspense>
  </main>;
}
