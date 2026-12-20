"use client";

import { useState } from "react";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import { aggregateHarvest, type HarvestGridRow } from "@/lib/harvest";
import { HARVEST_STRINGS } from "@/lib/i18n/harvest";
import { cn } from "@/lib/utils";
import { UNIT_LABELS } from "@/lib/constants";
import type { UnitType } from "@/types";
import { makeDemoOrders, demoSources, departments } from "./fixture";

export function DemoClient() {
  const [orders, setOrders] = useState(makeDemoOrders);
  const [openOnly, setOpenOnly] = useState(false);
  const [lang, setLang] = useState<"en" | "es">("en");
  const agg = aggregateHarvest(orders);
  const t = HARVEST_STRINGS[lang];
  function toggle(row: HarvestGridRow, next: boolean) {
    const ids = new Set(row.lineIds);
    setOrders(previous => previous.map(order => ({
      ...order,
      order_items: order.order_items?.map(line => line.id && ids.has(line.id) ? { ...line, picked_at: next ? "2026-12-20T20:00:00Z" : null } : line),
    })));
  }
  return (
    <main id="main" lang={lang} className="pb-10">
      <header className="page-header sticky top-0 z-30 print:hidden">
        <div className="flex justify-between items-center gap-3">
          <h1 className="page-title">Harvest simulation</h1>
          <div role="group" aria-label="Language" className="flex rounded-lg overflow-hidden border border-white/25">
            {(["en", "es"] as const).map(code => <button key={code} aria-pressed={lang === code} className={cn("min-h-[44px] px-3 font-bold", lang === code ? "bg-white text-farm-green" : "text-white")} onClick={() => setLang(code)}>{code.toUpperCase()}</button>)}
          </div>
        </div>
      </header>
      <div className="px-4 py-5 max-w-3xl mx-auto space-y-5">
        <section className="rounded-xl border border-amber-200 bg-amber-50 text-amber-950 p-4 space-y-2 print:hidden">
          <h2 className="text-lg font-bold">Practice only - no real orders</h2>
          <p className="text-sm">A deliberately large order for each of the four departments. The same harvest aggregation and checklist used in Phase 2 are shown below. Picked buttons update only this browser session; refresh or reset to start over.</p>
          <button onClick={() => { setOrders(makeDemoOrders()); setOpenOnly(false); }} className="min-h-[44px] rounded-lg border border-amber-300 bg-white px-4 font-semibold">Reset simulation</button>
        </section>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:hidden">
          {departments.map(department => {
            const lines = orders.find(order => order.restaurant?.id === department.id)?.order_items ?? [];
            return <div key={department.id} className="card p-3">
              <p className="text-sm font-semibold">{department.name}</p>
              <p className="text-2xl font-bold tabular-nums text-farm-green">{lines.length}</p>
              <p className="text-xs text-farm-muted">order lines</p>
            </div>;
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <p className="text-sm text-farm-muted"><strong>{agg.submittedOrderCount}</strong> departments &middot; <strong>{agg.totalLines}</strong> order lines &middot; <strong>{agg.itemCount}</strong> combined harvest tasks</p>
          <div role="group" aria-label="Show harvest items" className="inline-flex rounded-xl border border-farm-dark/15 bg-white p-1">
            {([false, true] as const).map(value => <button key={String(value)} aria-pressed={openOnly === value} onClick={() => setOpenOnly(value)} className={cn("min-h-[44px] px-3 rounded-lg font-semibold text-sm", openOnly === value ? "bg-farm-green text-white" : "text-farm-dark")}>{value ? (lang === "es" ? "Pendientes" : "To do") : (lang === "es" ? "Todos" : "All items")}</button>)}
          </div>
        </div>
        <HarvestGrid restaurants={agg.restaurantsInPlay} categories={agg.categories} containers={agg.containers}
          sources={demoSources} lang={lang} openOnly={openOnly} onToggleRow={toggle}
          labels={{ containersNeeded: t.containersNeeded, item: t.item, container: t.container, total: t.total, categoryLabels: t.categoryLabels }} />
        <section className="space-y-3 print:hidden">
          <h2 className="text-xl font-semibold">Original department orders</h2>
          <p className="text-sm text-farm-muted">Compare the exact source orders against the consolidated checklist.</p>
          {orders.map(order => <details key={order.restaurant?.id} className="card p-4">
            <summary className="font-semibold cursor-pointer min-h-[44px]">{order.restaurant?.name} ({order.order_items?.length ?? 0} lines)</summary>
            <div className="divide-y divide-farm-dark/10">
              {order.order_items?.map(line => <div key={line.id} className="flex justify-between gap-3 py-2 text-sm">
                <span>{line.availability_item?.item?.name}{[line.size_label, line.variety_key, line.color_key].filter(Boolean).map(detail => ` / ${detail}`)}</span>
                <span className="shrink-0 font-semibold tabular-nums">{line.quantity_requested} {UNIT_LABELS[line.unit_type as UnitType]}</span>
              </div>)}
            </div>
          </details>)}
        </section>
      </div>
    </main>
  );
}
