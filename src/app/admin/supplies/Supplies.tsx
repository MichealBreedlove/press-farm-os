"use client";

import { useState } from "react";
import Link from "next/link";
import Purchases from "./Purchases";
import { purchaseSchedule, type VendorBook } from "@/lib/operations/seed-purchases";
import SowingPrep, { SowingBreakdown } from "./SowingPrep";
import InventoryPanel from "@/app/admin/operations/InventoryPanel";
import { SEEDS_ENABLED } from "@/lib/constants";
import { inventorySummary, type InventoryData } from "@/lib/operations/inventory";
import { reorderList, reorderCsv, type Reorder, type SupplyData } from "@/lib/operations/reorder";

function List({ title, rows, empty, practice }: { title:string; rows:Reorder[]; empty:string; practice?:boolean }) {
  return <section aria-label={title} className="rounded-2xl border border-stone-200 bg-white p-4">
    <h2 className="text-lg font-semibold">{title}</h2>
    {rows.length === 0 && <p className="mt-2 text-sm text-stone-600">{empty}</p>}
    <ul className="divide-y divide-stone-200">
      {rows.map(row=><li key={row.key} className="break-inside-avoid py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold">{row.label}</h3>
          <strong className="rounded-lg bg-amber-50 px-2 py-1 text-sm text-amber-950">
            {row.amount == null ? "Review" :
              "Order " + row.amount.toLocaleString("en-US",{ maximumFractionDigits:3 }) + " " + row.unit}
          </strong>
        </div>
        <p className="mt-1 text-sm text-stone-700">{row.context} · {row.explanation}</p>
        <SowingBreakdown rows={row.sowings} />
        {row.lotChecks?.map(lot=><div key={lot.id} className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <strong>{lot.reason}</strong>
          {practice ? <p>{lot.label}</p> :
            <Link className="flex min-h-11 items-center underline" href={"/admin/seeds/"+lot.id} prefetch={false}>{lot.label}</Link>}
        </div>)}
      </li>)}
    </ul>
  </section>;
}

export default function Supplies({initial, practice=false, sowings=false, packetBook={}, orders=false}:{
  packetBook?:VendorBook|null; orders?:boolean;
  initial:SupplyData; practice?:boolean; sowings?:boolean;
}) {
  const [inventory,setInventory] = useState<InventoryData | null>(initial.inventory);
  const [tab,setTab] = useState(sowings && SEEDS_ENABLED ? "Sowings" : orders && SEEDS_ENABLED ? "Order list" : "Stock counts");
  // Don't render every lot on a direct visit to Sowings or the order list.
  // Once opened, leave the editor mounted so tab switches preserve drafts.
  const [stockOpened, setStockOpened] = useState(tab === "Stock counts");
  const [busy,setBusy] = useState(false);
  const current = inventory ?? initial.inventory;
  const stock = inventorySummary(current,"all");
  const list = reorderList(current,initial.plan);
  const seedIssue = SEEDS_ENABLED && (current.seedIssue || !initial.plan);
  const entries = [...list.supplies,...list.seeds];
  // Show a crop once. Dated buying instructions replace the plain seed
  // suggestion, while unresolved stock keeps the original review details.
  const dated = new Set(purchaseSchedule(initial.plan??[],{}).orders.map(o=>o.line.key));
  const remaining=list.seeds.filter(row=>!dated.has(row.key));
  const definite = entries.filter(row=>row.amount !== null).length;
  function exportList() {
    const url = URL.createObjectURL(new Blob(["\uFEFF",reorderCsv(list)],{type:"text/csv;charset=utf-8"}));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "farm-reorder-" + initial.today + ".csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  return <main id="main" className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-5 text-farm-dark [overflow-wrap:anywhere]">
    {!practice && SEEDS_ENABLED && <nav aria-label="Seed orders" className="flex flex-wrap gap-x-5 text-sm font-semibold text-farm-green-dark print:hidden">
      <Link className="inline-flex min-h-11 items-center underline" href="/admin/seeds/order" prefetch={false}>Seed order from the plan</Link>
    </nav>}
    <header>
      <h1 className="text-2xl font-semibold">Seeds &amp; supplies</h1>
      <p className="mt-1 text-sm text-stone-700">{initial.today} · {stock.low} low {current.seedIssue ? "supplies" : "stock records"}
        {" · "}{definite} suggested {definite === 1 ? "purchase" : "purchases"}
        {entries.length > definite && " · " + (entries.length - definite) + " to review"}
      </p>
      {seedIssue && <p role="alert" className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        Could not confirm the seed plan. Suggestions cover supplies only. Check the lot counts and reload before ordering.
      </p>}
    </header>
    <div className={"grid rounded-xl bg-stone-200 p-1 print:hidden "+(SEEDS_ENABLED?"grid-cols-3":"grid-cols-2")}>
      {["Stock counts","Order list",...(SEEDS_ENABLED?["Sowings"]:[])].map(label=>
        <button type="button" key={label} disabled={busy} aria-pressed={tab===label}
          onClick={() => {
            if (label === "Stock counts") setStockOpened(true);
            setTab(label);
          }} className={"min-h-11 rounded-lg px-1 text-sm font-semibold disabled:opacity-60 " +
            (tab===label ? "bg-farm-green-dark text-white" : "text-farm-dark")}>{label}</button>)}
    </div>

    {SEEDS_ENABLED && !seedIssue && !!initial.reviews?.length &&
      <details className="rounded-xl border border-amber-200 bg-amber-50 px-4 text-amber-950">
        <summary className="cursor-pointer py-3 font-semibold">Check seed use ({initial.reviews.length})</summary>
        <p className="text-sm">Check the planting and lot history before adjusting stock. These rows are separate from sowing targets. Affected orders stay under review.</p>
        <ul className="divide-y divide-amber-200 text-sm">
          {initial.reviews.map(r=><li className="py-3" key={r.id}>
            <strong>{r.name}</strong> · {r.date}{r.where && " · "+r.where}
            <p>{r.reason}</p>
            {r.lots.map(lot=>practice ? <p key={lot.id}>{lot.name}</p> :
              <Link key={lot.id} href={"/admin/seeds/"+lot.id} prefetch={false}
                className="flex min-h-11 items-center underline">Check {lot.name}</Link>)}
          </li>)}
        </ul>
        {!practice && <Link className="inline-flex min-h-11 items-center underline" href="/admin/crop-plan" prefetch={false}>Check the planting calendar</Link>}
      </details>}
    {stockOpened && <div hidden={tab!=="Stock counts"}>
      <InventoryPanel data={current} site="all" preview={practice} onChange={setInventory} onSaving={setBusy} />
    </div>}
    {tab==="Sowings" && !!initial.plan && !seedIssue &&
      <SowingPrep plan={initial.plan} today={initial.today} rangeEnd={initial.rangeEnd} practice={practice}/>}
    {tab==="Order list" && <div className="space-y-4">
      <p className="text-sm leading-relaxed text-stone-700">
        Suggestions use saved counts and thresholds. Check outstanding orders first. No purchases are made here.
      </p>
      <List title="Supplies to replenish" rows={list.supplies}
        empty={current.stock.length ? "All counted supplies are above their reorder points." : "Add an opening count and reorder point under Stock counts."} />
      {SEEDS_ENABLED && !seedIssue && <>
        <p className="text-sm leading-relaxed text-stone-700">
          Seed needs include planned sowings up to two weeks overdue and through {initial.rangeEnd}. Verify linked seed use before ordering.
          A low seed lot may be covered by another lot of the same crop and variety.
        </p>
        {list.seeds.some(r=>r.lotChecks?.length)&&<p className="rounded-xl bg-stone-100 p-3 text-sm">
          Possible matches are for review only. They do not change lot assignments or quantities.
        </p>}
        {initial.plan && <Purchases lines={initial.plan} initial={packetBook} today={initial.today} practice={practice}/>}
        {(!dated.size || !!remaining.length) && <List title={dated.size ? "Other seed needs" : "Seed needs"}
          rows={remaining} practice={practice}
          empty={initial.reviews?.length ? "Check seed use above before ordering." :
            initial.plan?.length ? "Recorded seed covers the planned sowings." : "No planned sowings in this period."} />}
      </>}
      {!!entries.length && !seedIssue && !practice && <button type="button" onClick={exportList}
        className="min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 text-sm font-semibold text-white print:hidden">
        Download order list (CSV)
      </button>}
      {practice && <p className="text-sm text-stone-700">Practice only · Reload to reset the counts.</p>}
    </div>}
  </main>;
}
