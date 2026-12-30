"use client";

import Link from "next/link";
import {useState} from "react";
import {ArrowUpRight,Sunrise} from "lucide-react";
import type {morning} from "@/lib/briefing/morning";

const destinations=[["/admin/briefing","Daily briefing"],["/admin/forecast-review","Forecasts"],["/admin/reports/performance","Performance"]];
export default function Morning({plan,practice=false}:{plan:ReturnType<typeof morning>;practice?:boolean}){
  const [expanded,setExpanded]=useState(false);
  const [choice,setChoice]=useState("");
  const first=plan.actions[0];
  const active=plan.actions.filter(a=>a.group==="Now").length;
  const visible=expanded?plan.actions:plan.actions.slice(0,3);
  return <section aria-label="Morning priorities" className="rounded-3xl border border-farm-dark/10 bg-white shadow-sm [overflow-wrap:anywhere]">
    <header className="rounded-t-3xl bg-farm-green-dark px-4 py-4 text-white sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold"><span className="inline-flex items-center gap-2 uppercase tracking-widest"><Sunrise size={18} aria-hidden/> Morning briefing</span>
        <span>{plan.today} · Pacific</span></div>
      <h2 className="mt-3 font-display text-2xl">{active?active+" "+(active===1?"priority":"priorities")+" for now":"Plan your day"}</h2>
      <p className="mt-1 text-sm text-white/90">{plan.warnings.length?"Some records need a second look.":"Start at the top. Check again after kitchen or field changes."}</p>
    </header>
    {!!plan.warnings.length&&<p role="status" className="bg-amber-50 px-4 py-3 text-sm text-amber-950">{plan.warnings.join(" ")}</p>}
    <ol className="divide-y divide-stone-100 px-4 sm:px-6">
      {visible.map(a=>{
        const body=<><span className={"rounded-lg px-2 py-1 text-xs font-semibold "+(a.group==="Now"?"bg-amber-100 text-amber-950":"bg-farm-green-light text-farm-green-dark")}>{a.group}</span>
          <span className="min-w-0 flex-1"><strong className={"block "+(a===first?"text-base":"text-sm")}>{a.title}</strong>
          {a.reason&&<span className="mt-1 block text-sm font-normal text-stone-600">{a.reason}</span>}</span>
          <ArrowUpRight size={17} className="shrink-0" aria-hidden/></>;
        const cls="flex w-full items-start gap-2 py-4 text-left text-farm-green-dark hover:underline";
        return <li key={a.href}>{practice?<button type="button" className={cls} onClick={()=>setChoice(a.title)}>{body}</button>:
          <Link href={a.href} prefetch={false} className={cls}>{body}</Link>}</li>;
      })}
    </ol>
    {practice&&choice&&<p role="status" className="mx-4 mb-2 rounded-lg bg-farm-cream p-3 text-sm">Practice only · {choice}. No records changed.</p>}
    {plan.actions.length>3&&<button type="button" className="min-h-12 w-full border-t border-stone-100 px-3 text-sm font-semibold text-farm-green-dark"
      aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?"Show top three":"Show all "+plan.actions.length+" actions"}</button>}
    {!practice&&<nav aria-label="Manager tools" className="flex flex-wrap justify-between gap-x-3 rounded-b-3xl bg-farm-green-light px-4">
      {destinations.map(([href,label])=><Link prefetch={false} key={href} href={href} className="inline-flex min-h-12 items-center text-sm font-semibold text-farm-green-dark underline">{label}</Link>)}</nav>}
  </section>;
}
