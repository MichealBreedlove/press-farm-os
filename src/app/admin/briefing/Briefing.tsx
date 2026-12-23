"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, Leaf, Truck, Users } from "lucide-react";
import { addDaysISO, formatDateShort, formatDeliveryDate } from "@/lib/utils";
import { attention, LOOKBACK, type Area, type BriefingData } from "@/lib/briefing/alerts";

const icons = { Harvest: Leaf, Deliveries: Truck, Planting: CalendarDays, Crew: Users };
const shortcuts = [
  ["Produce on hand", "/admin/produce"], ["Harvest & sowing", "/admin/planning"],
  ["Crop margins", "/admin/reports/operations#value"], ["Crew & costs", "/admin/operations"],
];

export function Briefing({ data, demo = false }: { data: BriefingData; demo?: boolean }) {
  const { today, warnings, alerts, days, orders } = data;
  const [filter, setFilter] = useState<"All" | "Needs attention" | Area>("All");
  const [limit, setLimit] = useState(12);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const urgent = alerts.filter(a => attention(a, today));
  const view = filter === "All" ? alerts : filter === "Needs attention" ? urgent : alerts.filter(a => a.area === filter);
  const rows = view.filter(a => (a.title + " " + a.detail + " " + a.label).toLowerCase().includes(search.toLowerCase().trim()));
  const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
  return <main id="main" className="min-h-screen bg-farm-cream pb-24 text-sm text-farm-dark [overflow-wrap:anywhere]">
    <header className="bg-farm-green-dark text-white">
      <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {demo ? <strong>Sample shift</strong> : <Link href="/admin/dashboard" prefetch={false} className="inline-flex min-h-11 items-center font-semibold">← Today</Link>}
          <span>{formatDeliveryDate(today)} · Pacific</span>
        </div>
        <h1 className="mt-2 font-serif text-4xl">Daily briefing</h1>
        <div className="mt-5 grid gap-3 border-t border-white/25 pt-4 sm:grid-cols-2">
          <div><p className="text-white/80">Due, overdue or flagged</p>
            <p className="text-xl font-semibold">{warnings.length ? "Partial · " : ""}{count(urgent.length,"action")}</p></div>
          <div><p className="text-white/80">Next 7 days including today</p>
            <p className="text-xl font-semibold">{days == null || orders == null ? "Counts unavailable" : count(days,"order day") + " · " + count(orders,"kitchen order")}</p></div>
        </div>
      </div>
    </header>
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5 sm:px-6">
      {!demo && <nav aria-label="Farm tools" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {shortcuts.map(([title, href]) => <Link key={href} href={href} prefetch={false}
          className="flex min-h-12 items-center justify-between gap-1 rounded-xl border border-farm-green/20 bg-white px-3 font-semibold text-farm-green-dark">
          {title}<ArrowRight size={16} className="shrink-0" aria-hidden /></Link>)}
      </nav>}
      {!!warnings.length && <div role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-950">
        <strong>Some checks are incomplete</strong>
        {warnings.map(w => <p key={w}>{w}</p>)}
        {!demo && <button type="button" className="min-h-11 font-bold underline" onClick={() => window.location.reload()}>Retry checks</button>}
      </div>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-bold">What needs doing</h2>
        <label className="w-full sm:w-72"><span className="sr-only">Search actions</span>
          <input type="search" className="min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-base" placeholder="Crop, kitchen or person"
            value={search} onChange={e => {setSearch(e.target.value); setLimit(12);}} />
        </label>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter actions">
        {(["All","Needs attention","Harvest","Deliveries","Crew","Planting"] as const).map(f =>
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => {setFilter(f);setLimit(12);}}
            className={"min-h-11 rounded-full border px-3 font-semibold " +
              (filter === f ? "border-farm-green-dark bg-farm-green-dark text-white" : "border-stone-200 bg-white")}>{f}</button>)}
      </div>
      <p className="text-stone-600" role="status">{rows.length} {rows.length === 1 ? "match" : "matches"} · Open work through {formatDateShort(addDaysISO(today,6))}. Delivery checks include the last {LOOKBACK} days.</p>
      {!rows.length && <div className="flex items-center gap-2 rounded-xl bg-white p-4">
        {!warnings.length && <CheckCircle2 size={20} aria-hidden />}
        {warnings.length ? "No matches in the available records." : search || filter !== "All" ? "No matching actions. Try All or clear the search." : "No open actions in this window."}
      </div>}
      <ul className="space-y-3">
        {rows.slice(0, limit).map(a => {
          const Icon = icons[a.area];
          const late = a.day < today;
          const action = "inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-farm-green underline underline-offset-4";
          return <li key={a.id} className="flex flex-wrap items-center gap-x-4 rounded-2xl border border-stone-200 bg-white px-4 py-3">
            <div className="min-w-0 flex-1 basis-72">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="inline-flex items-center gap-1"><Icon size={16} aria-hidden/>{a.label}</span>
                <time dateTime={a.day} className={"rounded-lg px-2 py-1 " + (late ? "bg-red-50 text-red-900" :
                  attention(a,today) ? "bg-amber-50 text-amber-950" : "bg-stone-100")}>
                  {late ? "Overdue · " : a.day === today ? "Today · " : ""}{formatDateShort(a.day)}</time>
              </div>
              <h3 className="mt-1 text-lg font-bold">{a.title}</h3>
              <p className="text-stone-700">{a.detail}</p>
            </div>
            {demo ? <button className={action} aria-expanded={selected === a.id} onClick={() => setSelected(selected === a.id ? "" : a.id)}>{a.action} →</button>
              : <Link prefetch={false} href={a.href} className={action}>{a.action} →</Link>}
            {demo && selected === a.id && <p className="basis-full border-t pt-3">On the farm this opens {a.href.startsWith("/admin/orders/") ? "the kitchen portions for " + formatDateShort(a.day) : a.href === "/admin/tasks" ? "the task list" : a.area === "Planting" ? "the planting calendar" : "the demand forecast"}. Sample records stay here.</p>}
          </li>;
        })}
      </ul>
      {rows.length > limit && <button type="button" className="min-h-12 w-full rounded-xl border border-farm-green p-3 font-bold" onClick={() => setLimit(l => l+12)}>Show more · {rows.length-limit} remaining</button>}
      <p className="text-stone-600">Harvest checks cover the amount left to pick on submitted orders. Farm planning shows the full requests. Confirm stock before cutting. Flags here don’t send messages or change orders.</p>
    </div>
  </main>;
}
