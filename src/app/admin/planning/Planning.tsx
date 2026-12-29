"use client";

import { lazy, Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Sprout, Scale, CalendarDays, ChartNoAxesColumn } from "lucide-react";
import { balances, trySupply, weekOf, type Balance, type PlanningData } from "@/lib/planning/plan";
import { WEEKS } from "@/lib/planning/supply";
import { day, qty, control, unitName, weekLabel } from "./format";
import HarvestAdvice from "./HarvestAdvice";

// The initial demand check on a phone does not need scheduling or finance code.
const ValuePanel = lazy(() => import("./ValuePanel"));
const SowPanel = lazy(() => import("./SowPanel"));

const tabs = [
  ["Demand", Scale], ["Harvest", Sprout], ["Sowing", CalendarDays], ["Value", ChartNoAxesColumn],
] as const;
type Tab = typeof tabs[number][0];
const labels: Record<string, string> = { press: "PRESS", "press-bar": "PRESS Bar", understudy: "Understudy", events: "Events" };
const tone = {
  Short: "bg-red-50 text-red-900", Extra: "bg-blue-50 text-blue-900",
  Even: "bg-emerald-50 text-emerald-900", Check: "bg-amber-50 text-amber-950",
};

function result(r: Balance) {
  if (r.supply == null) return "Check supply";
  if (r.status === "Even") return "On target";
  return qty(Math.abs(r.supply - r.need)) + (r.status === "Short" ? " short" : " unallocated");
}

function DemandRow({ row: r, data, names, onPlan, kitchen, trial, onTrial }: {
  row: Balance; data: PlanningData; names: Record<string, string>; onPlan: () => void; kitchen: string;
  trial: string; onTrial: (amount: string) => void;
}) {
  const valid = trial !== "" && trySupply(r, trial) !== r;
  const kitchens = [...new Set(r.demand.map(d => d.kitchen))];
  return (
    <article className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold leading-tight">{r.item.name}</h3>
          <div className="mt-1 text-stone-600">{unitName(r.unit)} · {r.unit.toUpperCase()}</div>
        </div>
        <strong className={"rounded-lg px-2.5 py-1.5 " + tone[r.status]}>{result(r)}</strong>
      </div>
      <dl className="my-3 grid grid-cols-3 gap-2 border-y border-stone-100 py-3 tabular-nums">
        {([["Ordered", qty(r.booked)], ["Plan for", qty(r.need)], [valid ? "Trial harvest" : "Est. harvest", r.supply == null ? "Unknown" : qty(r.supply)]] as const)
          .map(([k,v]) => <div key={k}><dt className="text-xs text-stone-600">{k}</dt><dd className="text-base font-bold text-farm-green-dark sm:text-xl">{v}</dd></div>)}
      </dl>
      {!valid && <HarvestAdvice data={data} row={r} names={names} />}
      {kitchens.map(k => {
        const rows = r.demand.filter(d => d.kitchen === k);
        return <div key={k} className={"mb-2 rounded-lg p-2 " + (k === kitchen ? "bg-farm-green-light" : "bg-stone-50")}>
          <div className="flex justify-between gap-2 font-semibold"><span>{names[k]}</span><span>{qty(rows.reduce((n,d) => n + d.estimate,0))} {r.unit.toUpperCase()}</span></div>
          {rows.map(d => <div key={d.variant} className="text-stone-700">
            {d.variant && <div>{d.variant} · {qty(d.estimate)} {r.unit.toUpperCase()}</div>}
            {d.estimate > d.booked && <div>{qty(d.estimate - d.booked)} estimated beyond orders · {d.historyWeeks} of 8 recent weeks{d.seasonal && " · prior season included"}</div>}
            {d.short > 0 && <div className="text-amber-900">{qty(d.short)} {r.unit.toUpperCase()} short in the previous 8 weeks</div>}
          </div>)}
          {r.bookings.filter(b => b.kitchen === k).map((b,i) => <div key={i} className="mt-1 text-stone-700">
            <b>{day(b.day)}</b> · {qty(b.qty)} {r.unit.toUpperCase()} ordered{b.event && <b className="text-pf-master-violet"> · Event</b>}{b.variant && " · " + b.variant}
          </div>)}
        </div>;
      })}
      {!kitchens.length && <p>No matching demand in this view.</p>}
      {r.reasons.map(reason => <p key={reason} className="mt-1 text-amber-950">{reason}</p>)}
      <details className="mt-2 rounded-lg bg-farm-cream px-3">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold text-farm-green-dark">{valid ? "Edit trial harvest" : "Try a harvest amount"}</summary>
        <div className="pb-3">
          <label>Available {unitName(r.unit)} this week
            <input type="text" inputMode="decimal" autoComplete="off" value={trial} placeholder="Enter total across kitchens"
              aria-invalid={!!trial && !valid} onChange={e => onTrial(e.target.value)} className={control} />
          </label>
          <p className="mt-2" role="status">{trial && !valid ? "Enter zero or more, with up to three decimal places." :
            valid ? "Trial result · " + result(r) : "Check the field first. Enter zero only if none is available."}</p>
          <p className="mt-1 text-stone-600">Replaces this week’s estimate until you reset or leave the page. Count each tray in one pack size only. Check delivery dates separately.</p>
          {trial && <button type="button" className="min-h-11 font-semibold underline" onClick={() => onTrial("")}>Reset amount</button>}
        </div>
      </details>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4">
        {r.need > 0 && !r.item.is_archived && <button type="button" onClick={onPlan} className="min-h-11 font-semibold text-farm-green-dark underline underline-offset-4">Plan a sowing</button>}
        {r.booked > 0 && !data.demo && <Link prefetch={false} href="/admin/orders" className="inline-flex min-h-11 items-center font-semibold text-farm-green-dark underline underline-offset-4">View orders</Link>}
      </div>
    </article>
  );
}

function HarvestPanel({ data }: { data: PlanningData }) {
  return <section className="space-y-3">
    <h2 className="text-xl font-semibold">Harvest windows</h2>
    <p>All kitchens · next 12 weeks. Check dates and amounts in the field. Each tray can be packed only once.</p>
    <details className="rounded-xl bg-white px-4">
      <summary className="cursor-pointer py-3 font-semibold">How to build a yield history</summary>
      <p className="pb-4">Enter the row length and confirm each harvest amount. When a catalog yield is missing, we can use the median recorded per foot from at least three finished plantings at the same site with the same crop, variety, harvest size and pack. A checked order without a measured amount cannot establish a yield.</p>
    </details>
    <div className="grid gap-3 sm:grid-cols-2">
      {data.windows.map((w,i) => <article key={i} className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-farm-green-dark">{w.source}</div>
        <h3 className="mt-1 text-lg font-semibold">{w.name}</h3>
        <p className="my-1">{w.start && w.end ? day(w.start) + " – " + day(w.end) : "Window unknown"}</p>
        <p className="text-stone-600">{w.note}</p>
        {w.measured && <p className="mt-2 text-farm-green-dark">Median of {w.measured.plantings} finished plantings · {qty(w.measured.perFoot)} {w.measured.unit.toUpperCase()} per row foot</p>}
        <p className="mt-3 font-semibold">{Object.entries(w.yields).length ? "Estimated remaining · " +
          Object.entries(w.yields).map(([u,n]) => qty(n) + " " + unitName(u)).join(" or ") : "Yield unknown"}</p>
        {w.check && <p className="mt-2 text-amber-900">{w.check}</p>}
      </article>)}
    </div>
    {!data.windows.length && <p>No active harvest windows recorded.</p>}
    {!data.demo && <div className="flex flex-wrap gap-4 font-semibold text-farm-green-dark underline">
      <Link className="py-3" href="/admin/crop-plan">Planting calendar</Link>
      <Link className="py-3" href="/admin/microgreens/trays">Check trays</Link>
      <Link className="py-3" href="/admin/items">Review item yields</Link>
    </div>}
  </section>;
}

export default function Planning({ data, sample, initialRun }: { data: PlanningData; sample?: "planting" | "harvest";
  initialRun?:{week:number;key:string;estimates:boolean;target:number;weeks:number;first:string} }) {
  const { today, score } = data;
  const names = { ...data.kitchens, ...labels };
  const orderDays = useMemo(() => [...new Set(data.bookings.map(b => b.day))].sort(), [data.bookings]);
  const first = orderDays[0] ? weekOf(today, orderDays[0]) : 0;
  const [week, setWeek] = useState(initialRun?.week ?? (sample === "planting" ? 3 : first));
  const [tab, setTab] = useState<Tab>(initialRun || sample === "planting" ? "Sowing" : "Demand");
  const [estimate, setEstimate] = useState(initialRun?.estimates??false);
  const [kitchen, setKitchen] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [selection, setSelection] = useState(initialRun?.key??"");
  const [trials, setTrials] = useState<Record<string, string>>({});
  const trialKey = (id: string) => week + "/" + id;
  const compare = tab === "Demand" || tab === "Sowing";
  const rows = useMemo(() => balances(estimate ? data : { ...data, forecast: data.forecast.filter(d => d.booked > 0)
    .map(d => ({ ...d, estimate: d.booked })) }, week), [data, estimate, week]);
  const scenario = useMemo(() => rows.map(r => trySupply(r, trials[week + "/" + r.id])), [rows, trials, week]);
  const visible = scenario.filter(r => (!kitchen || r.demand.some(d => d.kitchen === kitchen)) &&
    (r.item.name + " " + r.demand.map(d => d.variant).join(" ")).toLowerCase().includes(search.trim().toLowerCase()));
  const filtered = visible.filter(r => !status || r.status === status);
  const days = orderDays.filter(d => weekOf(today, d) === week).length;
  const go = (t: Tab, id = "") => {
    setTab(t); setSelection(id);
    window.scrollTo(0, 0);
  };
  return (
    <main id="main" className="mx-auto max-w-5xl space-y-4 px-4 pb-10 pt-3 text-sm text-stone-900 [overflow-wrap:anywhere] sm:px-6">
      {!sample && <div className="flex flex-wrap justify-between gap-x-4 font-semibold text-farm-green-dark">
        <Link prefetch={false} href="/admin/dashboard" className="inline-flex min-h-11 items-center gap-2"><ArrowLeft size={17} aria-hidden /> Today</Link>
        <Link href="/admin/farm-plan" prefetch={false} className="inline-flex min-h-11 items-center underline">Farm outlook</Link>
        <Link href="/admin/operations" prefetch={false} className="inline-flex min-h-11 items-center underline">Farm operations</Link>
      </div>}
      <header className="rounded-3xl bg-pf-master-dark-green p-5 text-white sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-200">Press Farm · {day(today)} · Pacific</p>
        <h1 className="my-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Farm planning</h1>
        <p className="text-stone-200">Compare kitchen orders with the harvest. {data.demo ? "Practice with a sample crew in Sowing. No dates or tasks will be saved." : "A manager confirms work separately in Sowing."}</p>
        <p className="mt-4 border-t border-white/20 pt-3 font-medium">
          {orderDays.length ? "Next delivery with orders · " + day(orderDays[0]) : "No orders on file for the next 12 weeks"}
        </p>
      </header>
      <nav aria-label="Planning views" className="grid grid-cols-4 gap-1 rounded-2xl border border-stone-200 bg-white p-1">
        {tabs.map(([label, Icon]) => <button key={label} type="button" aria-pressed={tab === label} onClick={() => go(label)}
          className={"flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold sm:flex-row sm:gap-2 sm:text-sm " +
            (tab === label ? "bg-farm-green-dark text-white" : "text-stone-700 hover:bg-stone-100")}>
          <Icon size={18} aria-hidden />{label}
        </button>)}
      </nav>
      {!sample && tab === "Sowing" && (!data.succession?.rows.length || !!data.succession.unresolved) &&
        <section className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <h2 className="font-bold">Before scheduling field work</h2>
          {!data.succession?.rows.length
            ? <p>Open the planting calendar and choose Plan tools, then Change next to Field. Confirm the row counts and measured lengths in each quadrant and save. The initial numbers are suggestions.</p>
            : <p>Review {data.succession.unresolved} existing planting records with incomplete locations. Confirm their quadrants and rows before reserving space.</p>}
          <p>You can still check a draft by hand. Microgreens use tray space separately.</p>
          {data.demo ? <p>Save layout changes on the live site only after checking the field.</p> :
            <Link href="/admin/crop-plan" prefetch={false} className="inline-flex min-h-11 items-center font-semibold underline">Open planting calendar →</Link>}
        </section>}
      {compare && <>
        {Object.values(trials).some(Boolean) && <div className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl bg-blue-50 px-3 py-1 text-blue-950">
          <span>Trial harvest amounts in use · no changes saved</span>
          <button type="button" className="min-h-11 font-semibold underline" onClick={() => setTrials({})}>Reset all trials</button>
        </div>}
        {data.skipped > 0 && <p role="alert" className="rounded-xl bg-amber-100 p-3">{data.skipped} incomplete order lines excluded. Verify the original orders.</p>}
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <label className="min-w-0 font-semibold">Delivery week
            <select className={control} value={week} onChange={e => {setWeek(Number(e.target.value)); setSelection(""); setStatus("");}}>
              {Array.from({ length: WEEKS }, (_,i) => <option key={i} value={i}>{weekLabel(today, i)}{i === 0 ? " · This week" : ""}{orderDays.some(d => weekOf(today, d) === i) ? " · Ordered" : ""}</option>)}
            </select>
          </label>
          <label className="min-w-0 font-semibold">Plan using
            <select value={estimate ? "estimate" : "ordered"} className={control} onChange={e => {setEstimate(e.target.value === "estimate"); setSelection(""); setStatus("");}}>
              <option value="ordered">Confirmed orders only</option><option value="estimate">Orders plus estimates</option>
            </select>
          </label>
        </div>
        {estimate && <section className="rounded-xl border border-amber-200 bg-amber-50 px-4 pt-3 text-amber-950">
          <p className="font-semibold">Estimates only · {score.errorPct == null ? "Too little history to measure error" :
            Math.round(score.errorPct) + "% historical error"} · Check with chefs</p>
          {score.requested > 0 && <p className="mt-1">Over the last four weeks, we anticipated {score.matched} of {score.requested} weekly requests by kitchen, crop, pack and selection. Quantities can differ.</p>}
          {score.withheld[week] > 0 && <p className="mt-1">Held back {score.withheld[week]} {score.withheld[week] === 1 ? "estimate" : "estimates"} this week due to limited repeat history. All confirmed orders are still included.</p>}
          <details>
            <summary className="cursor-pointer py-3 font-semibold">How reliable are these estimates?</summary>
            <div className="space-y-2 pb-4">
              <p>We use eight weeks of requests, including shortages and quiet weeks. We limit the largest week to the second largest. We need orders in four weeks with one in the last two. Event orders count once and never repeat automatically.</p>
              <p>With repeat orders around this time last year, that season contributes 25% and two recent ordering weeks can qualify. Beyond four weeks we require both seasons.</p>
              <p>We tested both methods on {score.samples} weekly cases without advance bookings. This includes missed requests and forecasts for quiet weeks. We compare the next week only. Error can exceed 100%.</p>
              {score.baselinePct != null && <p>Previous method on those same cases · {Math.round(score.baselinePct)}% error. Lower is better. We divide absolute errors by requested volume for each pack unit, then average across units.</p>}
              {score.silentUnits > 0 && <p>Pack units with no requests have no percentage score. They had {score.silentPredictions} false alarms with this method and {score.silentBaseline} with the previous one.</p>}
            </div>
          </details>
        </section>}
      </>}
      {tab === "Demand" && <>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold">Kitchen demand</h2>
          <span>{days} {days === 1 ? "order day" : "order days"} · all kitchens</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Kitchen
            <select value={kitchen} className={control} onChange={e => {setKitchen(e.target.value); setStatus("");}}>
              <option value="">All kitchens</option>
              {Object.keys(data.kitchens).sort().map(k => <option key={k} value={k}>{names[k]}</option>)}
            </select>
          </label>
          <label>Find a crop<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, size or variety" className={control} /></label>
        </div>
        {kitchen && <p>Showing crops for <b>{names[kitchen]}</b>. Farm totals still include every kitchen sharing the harvest.</p>}
        <div className="flex flex-wrap gap-2" aria-label="Filter crop and pack combinations">
          {([["","All"],["Check","Check supply"],["Short","Short"],["Extra","Unallocated"],["Even","On target"]] as const).map(([key,label]) => (
            <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)}
              className={"min-h-11 rounded-xl border px-3 text-sm font-semibold " + (status === key ? "border-farm-green-dark bg-farm-green-dark text-white" : "border-stone-200 bg-white")}>
              {label} · {visible.filter(r => !key || r.status === key).length}
            </button>
          ))}
        </div>
        <p className="text-stone-600">Counts are crop and pack combinations. Unknown harvest amounts need a field check. Unallocated amounts may still be needed for later orders.</p>
        {!days && !estimate && <button className="min-h-11 rounded-xl bg-farm-green-light px-4 py-3 font-semibold text-farm-green-dark" onClick={() => {setEstimate(true); setStatus("");}}>No orders this week · Show estimates</button>}
        {filtered.length === 0 && <p role="status" className="rounded-xl bg-white p-4">No matches. Try another week, kitchen or filter.</p>}
        <div className="grid items-start gap-3 md:grid-cols-2">
          {filtered.map(r => <DemandRow key={trialKey(r.id)} row={r} data={data} names={names} kitchen={kitchen} onPlan={() => go("Sowing",r.id)}
            trial={trials[trialKey(r.id)] ?? ""} onTrial={amount => {
              setStatus("");
              setTrials(old => ({ ...old, [trialKey(r.id)]: amount }));
            }} />)}
        </div>
        <details className="rounded-2xl bg-white px-4">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between font-semibold">How harvest estimates work <ChevronDown size={16} aria-hidden /></summary>
          <p className="pb-4">Field yield is spread over the harvest window and capped by recorded picks. Tray estimates count active, unused trays once on their expected harvest date or today if still in the window. Verify the crop and timing before promising a delivery.</p>
        </details>
      </>}
      {tab === "Harvest" && <HarvestPanel data={data} />}
      <Suspense fallback={<p role="status" className="p-4">Loading {tab.toLowerCase()}…</p>}>
      {tab === "Sowing" && <SowPanel key={[week,estimate,selection,JSON.stringify(trials)].join("-")} initial={selection} data={data}
        suggested={initialRun && initialRun.week===week && initialRun.key===selection && initialRun.estimates===estimate && !Object.keys(trials).length ? initialRun:undefined}
        estimates={estimate} trials={trials} options={scenario.filter(r => r.need > 0 && !r.item.is_archived)} />}
      {tab === "Value" && (data.value ? <ValuePanel sample={!!sample} report={data.value} names={Object.fromEntries(data.items.map(i => [i.id,i.name]))} />
        : <p role="alert">Financial records could not load. Refresh before using the totals.</p>)}
      </Suspense>
    </main>
  );
}
