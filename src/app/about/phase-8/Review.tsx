"use client";

import {lazy,Suspense,useMemo} from "react";
import Link from "next/link";
import {sampleFieldGuide} from "@/lib/operations/field-guide";
import {sampleSupplies} from "@/app/admin/supplies/samples";
import {practiceDashboard} from "./example";

const FarmPlan=lazy(()=>import("@/app/admin/farm-plan/FarmPlan"));
const FieldGuide=lazy(()=>import("@/app/admin/field-guide/FieldGuide"));
const Reconciliation=lazy(()=>import("@/app/admin/reconciliation/Reconciliation"));
const Supplies=lazy(()=>import("@/app/admin/supplies/Supplies"));
const sections=[["outlook","Farm outlook"],["field","Field map"],["counts","Yield & stock"],["supplies","Supplies"]];
export default function Review({view}:{view?:string}){
  const active=sections.some(([key])=>key===view)?view:"outlook";
  const dashboard=useMemo(()=>active==="outlook"?practiceDashboard():null,[active]);
  return <div className="min-h-screen bg-farm-cream text-farm-dark">
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto max-w-5xl space-y-3 px-4 py-4 sm:px-6">
        <p className="flex flex-wrap justify-between gap-2 text-sm font-semibold"><span>Press Farm · Phase 8 preview</span>
          <span className="text-amber-900">Sample data only · Reload to reset</span></p>
        <nav aria-label="Preview sections" className="flex flex-wrap gap-1">{sections.map(([key,label])=>
          <Link prefetch={false} key={key} href={"/about/phase-8?view="+key} aria-current={active===key?"page":undefined}
            className={"inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold "+(active===key?"bg-farm-green-dark text-white":"bg-stone-100 text-farm-green-dark")}>{label}</Link>)}</nav>
      </div>
    </header>
    <Suspense fallback={<p role="status" className="p-5">Loading practice records…</p>}>
      {dashboard&&<FarmPlan data={dashboard} practice/>}
      {active==="field"&&<FieldGuide initial={sampleFieldGuide()} practice/>}
      {active==="counts"&&<Reconciliation practice/>}
      {active==="supplies"&&<Supplies initial={sampleSupplies()} practice/>}
    </Suspense>
  </div>;
}
