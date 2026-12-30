"use client";

import {lazy,Suspense} from "react";
import Link from "next/link";
import {Sprout, Warehouse, Map, ArrowRight, Droplets, FileText} from "lucide-react";

const screens=[
  {id:"planning",title:"Planting & crew",icon:Sprout,view:lazy(()=>import("./PlanningSample")),
    tip:"A smaller basil run fits the available row. Review the suggestion or open Crew to balance daily work."},
  {id:"greenhouse",title:"Trays & seed",icon:Warehouse,view:lazy(()=>import("./GreenhouseSample")),
    tip:"Find the first shelf shortage. Try a new rack capacity or change packet size and delivery time."},
  {id:"water",title:"Irrigation",icon:Droplets,view:lazy(()=>import("./WaterSample")),
    tip:"Try a dry root zone with zero inches received. Switch to restaurant beds or the greenhouse to compare advice."},
  {id:"field",title:"Soil & expansion",icon:Map,view:lazy(()=>import("./FieldSample")),
    tip:"Check the last crop family, add a soil reading or sketch an expansion without changing the farm map."},
  {id:"weekly",title:"Weekly report",icon:FileText,view:lazy(()=>import("./ReportSample")),
    tip:"Compare the last two completed weeks, inspect work needing attention, or download the sample report."},
];

export default function Review({view}:{view?:string}) {
  const index=Math.max(0,screens.findIndex(s=>s.id===view));
  const active=screens[index], next=screens[(index+1)%screens.length];
  const Screen=active.view;
  return <div className="min-h-screen bg-farm-cream text-farm-dark [overflow-wrap:anywhere]">
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto max-w-5xl space-y-3 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-xs uppercase tracking-widest text-farm-green-dark">Press Farm · Phase 9</strong>
          <span className="text-sm font-medium text-amber-950">Sample data only · Reload to reset</span>
        </div>
        <nav aria-label="Preview sections" className="flex flex-wrap gap-1">
          {screens.map(({id,title,icon:Icon})=><Link key={id} href={"/about/phase-9?view="+id}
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
      <Link href={"/about/phase-9?view="+next.id} className="my-5 inline-flex min-h-12 items-center gap-2 font-semibold text-farm-green-dark" prefetch={false}>
        Next · {next.title}<ArrowRight size={18} aria-hidden/>
      </Link>
    </div>
  </div>;
}
