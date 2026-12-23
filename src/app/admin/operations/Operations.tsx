"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, ClipboardList, Coins, MapPin, Package, Users } from "lucide-react";
import { crewSummary, type CrewData } from "@/lib/operations/crew";
import { inventorySummary, type InventoryData } from "@/lib/operations/inventory";
import { sites, byPlace, type Site, type Places } from "@/lib/operations/places";
import type { CostData } from "@/lib/operations/costs";
import type { Outlook } from "@/lib/operations/weather";
import CrewPanel from "./CrewPanel";
import InventoryPanel from "./InventoryPanel";
import CostsPanel from "./CostsPanel";
import PlacesPanel from "./PlacesPanel";
import OutlookPanel from "./OutlookPanel";

const panels = { Overview: ClipboardList, Crew: Users, Stock: Package, Places: MapPin, Costs: Coins };
type Panel = keyof typeof panels;
type Props = {
  initialPanel?: Panel;
  today: string; preview: boolean; crew: CrewData | null; inventory: InventoryData | null;
  places: Places | null; costs: CostData | null; weather: Outlook[];
};

function Missing({ name }: { name: string }) {
  return <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-950">
    {name} records could not load. Refresh to try again. Other sections are still available.
  </p>;
}

export default function Operations(props: Props) {
  const { today, preview, places, weather } = props;
  const [panel, setPanel] = useState<Panel>(props.initialPanel ?? "Overview");
  const [site, setSite] = useState<Site>("all");
  const [crew, setCrew] = useState(props.crew);
  const [inventory, setInventory] = useState(props.inventory);
  const [costs, setCosts] = useState(props.costs);
  const jobs = crew && crewSummary(crew, site);
  const stock = inventory && inventorySummary(inventory, site);
  const garden = places && byPlace(places, site, today);
  const incomplete = inventory?.seedIssue && (site === "all" || site === "unplaced");
  const date = new Date(today + "T12:00:00Z").toLocaleDateString("en-US",{
    timeZone:"UTC", weekday:"long", month:"long", day:"numeric",
  });
  const checks: { to: Panel; title: string; count: number | null; note: string; warn: boolean }[] = [
    { to:"Crew", title:"Tasks due or overdue", count:jobs && jobs.overdue + jobs.due, warn:!!jobs?.overdue,
      note:jobs ? jobs.overdue + " overdue · " + jobs.completed + " finished today" : "Crew data unavailable" },
    { to:"Stock", title:"Low stock", count:incomplete ? null : stock && stock.low, warn:!!stock?.low,
      note:incomplete ? "Seed counts unavailable. Review supplies." : stock ? stock.total + " stock records · Check before reordering" : "Inventory unavailable" },
    { to:"Crew", title:"Suggested jobs", count:jobs && jobs.suggested, warn:false,
      note:jobs ? "Review before assigning to a crew member" : "Crew data unavailable" },
    { to:"Places", title:"Harvest dates to review", count:garden && garden.missing.length + garden.past.length,
      warn:!!(garden?.missing.length || garden?.past.length),
      note:garden ? garden.missing.length + " missing or invalid · " + garden.past.length + " past the window" : "Growing areas unavailable" },
  ];

  return <main id="main" className="min-h-screen bg-farm-cream pb-28 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="bg-farm-green-dark text-white">
      <div className="mx-auto max-w-4xl px-3 pb-5 pt-1 sm:px-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
          <Link prefetch={false} href="/admin/dashboard" className="inline-flex min-h-11 items-center gap-1 font-semibold text-white">
            <ArrowLeft size={16} aria-hidden />Today</Link>
          <Link prefetch={false} href="/admin/planning" className="inline-flex min-h-11 items-center gap-1 font-semibold text-white">
            Farm planning<ArrowRight size={16} aria-hidden /></Link>
        </div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-white/85">{date} · Pacific</p>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Farm operations</h1>
      </div>
    </header>
    <div className="mx-auto max-w-4xl space-y-4 px-3 pt-4 sm:space-y-5 sm:px-6">
      {preview && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
        <strong>Practice mode.</strong> Assignments, stock changes and costs on this page reset on refresh. Other pages may use live records.
      </p>}
      <nav aria-label="Farm operations" className="grid grid-cols-5 gap-1 rounded-2xl border border-stone-200 bg-white p-1">
        {(Object.keys(panels) as Panel[]).map(name => {
          const Icon = panels[name];
          return <button type="button" key={name} aria-pressed={panel === name} onClick={() => setPanel(name)}
            className={"flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-semibold sm:flex-row sm:gap-2 sm:text-sm " +
              (panel === name ? "bg-farm-green-dark text-white" : "text-farm-green-dark hover:bg-stone-100")}>
            <Icon size={19} aria-hidden />{name}
          </button>;
        })}
      </nav>
      {panel !== "Costs" ? <label className="flex items-center gap-3 font-semibold">Location
        <select className="min-h-11 min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 text-base font-normal"
          value={site} onChange={e => setSite(e.target.value as Site)}>
          {Object.entries(sites).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label> : <p>Costs cover the whole farm. Deliveries are tracked by crop across all locations.</p>}
      <p role="status" className="sr-only">{panel} · {panel === "Costs" ? "All locations" : sites[site]}</p>
      {panel === "Overview" && <>
        <section aria-label="Daily checks" className="space-y-3">
          <h2 className="text-xl font-semibold">What needs attention?</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {checks.map(c => <button key={c.title} type="button" onClick={() => setPanel(c.to)}
              className="flex min-h-20 items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left hover:border-farm-green sm:p-4">
              <span className={"grid min-h-11 min-w-11 shrink-0 place-items-center rounded-xl px-1 text-2xl font-semibold tabular-nums " +
                (c.warn || c.count === null ? "bg-amber-100 text-amber-950" : "bg-farm-green-light text-farm-green-dark")}>{c.count ?? "—"}</span>
              <span className="flex-1"><strong className="block text-base">{c.title}</strong>
                <span className="text-stone-600">{c.note}</span></span>
              <ArrowRight className="shrink-0 text-farm-green" size={16} aria-hidden />
            </button>)}
          </div>
        </section>
        <nav aria-label="More farm tools" className="grid gap-2 sm:grid-cols-2">
          <Link href="/admin/reports/operations" prefetch={false} className="flex items-center justify-between min-h-12 rounded-xl border border-stone-200 bg-white px-4 py-3 text-farm-green-dark font-semibold">Reports and activity<ArrowRight size={16} aria-hidden /></Link>
          <Link href="/practice?lang=en" prefetch={false} className="flex items-center justify-between min-h-12 rounded-xl border border-stone-200 bg-white px-4 py-3 text-farm-green-dark font-semibold">Practice a delivery<ArrowRight size={16} aria-hidden /></Link>
        </nav>
        <OutlookPanel today={today} site={site} weather={weather} />
      </>}
      {panel === "Crew" && (crew ? <CrewPanel data={crew} site={site} preview={preview} onChange={setCrew} /> : <Missing name="Crew" />)}
      {panel === "Stock" && (inventory ? <InventoryPanel data={inventory} site={site} preview={preview} onChange={setInventory} /> : <Missing name="Stock" />)}
      {panel === "Places" && (places ? <PlacesPanel data={places} site={site} today={today} crew={crew} /> : <Missing name="Growing area" />)}
      {panel === "Costs" && (costs ? <CostsPanel data={costs} preview={preview} onChange={setCosts} /> : <Missing name="Cost" />)}
    </div>
  </main>;
}
