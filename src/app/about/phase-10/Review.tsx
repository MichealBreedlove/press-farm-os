"use client";

import {lazy,Suspense} from "react";
import Link from "next/link";
import {Sprout, Sunrise, Map, ArrowRight, Users, ChartColumn} from "lucide-react";

const screens=[
  {id:"morning",title:"Morning",icon:Sunrise,view:lazy(()=>import("./MorningSample")),
    tip:"Start with the shared harvest. Expand the list to see the rain warning and unbooked rows."},
  {id:"forecast",title:"Forecasts",icon:Sprout,view:lazy(()=>import("./ForecastSample")),
    tip:"Try 20 row feet and check the evidence for the yield estimate. Compare kitchen demand one week at a time."},
  {id:"field",title:"Map & expansion",icon:Map,view:lazy(()=>import("./MapSample")),
    tip:"Jump to a crop’s harvest window. Below the map, pin a five-acre trial and adjust its water and labor assumptions."},
  {id:"crew",title:"Crew",icon:Users,view:lazy(()=>import("./CrewSample")),
    tip:"Try a shared assignment. Add a field note, resume it and confirm completion. Switch to Spanish to review the crew controls."},
  {id:"performance",title:"Performance",icon:ChartColumn,view:lazy(()=>import("./PerformanceSample")),
    tip:"Compare measured output for each unit. Check missed deadlines and logged waste, or export both periods."},
];

export default function Review({view}:{view?:string}) {
  const index=Math.max(0,screens.findIndex(s=>s.id===view));
  const active=screens[index], next=screens[(index+1)%screens.length];
  const Screen=active.view;
  return <div className="min-h-screen bg-farm-cream text-farm-dark [overflow-wrap:anywhere]">
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto max-w-5xl space-y-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xs uppercase tracking-widest text-farm-green-dark">Press Farm · Phase 10</strong>
          <span className="text-sm font-medium text-amber-950">Sample data only · Reload to reset</span>
        </div>
        <nav aria-label="Preview sections" className="flex flex-wrap gap-1">
          {screens.map(({id,title,icon:Icon})=><Link key={id} href={"/about/phase-10?view="+id}
            prefetch={false} aria-current={active.id===id?"page":undefined}
            className={"inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold "+
              (id===active.id?"bg-farm-green-dark text-white":"bg-stone-100 text-farm-green-dark")}>
            <Icon aria-hidden size={16}/>{title}
          </Link>)}
        </nav>
        <p className="text-sm text-stone-700">{active.tip}</p>
      </div>
    </header>
    <div className="mx-auto max-w-5xl px-3 py-4 sm:px-6">
      <Suspense fallback={<p role="status">Loading sample records…</p>}><Screen key={active.id}/></Suspense>
      <Link href={"/about/phase-10?view="+next.id} className="my-5 inline-flex min-h-12 items-center gap-2 font-semibold text-farm-green-dark" prefetch={false}>
        Next · {next.title}<ArrowRight size={18} aria-hidden/>
      </Link>
    </div>
  </div>;
}
