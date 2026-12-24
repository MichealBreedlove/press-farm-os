import Link from "next/link";
import type { loadField } from "@/lib/reports/field-server";
import { formatCurrency, formatDateShort } from "@/lib/utils";

type SummaryData = Awaited<ReturnType<typeof loadField>>;
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const money = (n: number | null) => n == null ? "Unknown" : formatCurrency(n);
const count = (n: number | null | undefined) => n == null ? "Unavailable" : number.format(n);
const card = "space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const heading = "text-xl font-semibold text-farm-green-dark";
const muted = "text-sm text-stone-600";

function Missing({ name }: { name: string }) {
  return <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">
    {name} could not load. Refresh to try again.
  </p>;
}

function Quantities({ title, rows, first, second }: {
  title: string; rows: SummaryData["production"]["planting"]; first: string; second?: string;
}) {
  if (rows == null) return <Missing name={title} />;
  if (!rows.length) return <p className={muted}>{title} · No entries</p>;
  return <div>
    <h3 className="mb-2 font-semibold">{title}</h3>
    <table className="w-full table-fixed text-left tabular-nums">
      <caption className="sr-only">{title}</caption>
      <thead className="bg-stone-100 text-xs text-stone-700">
        <tr><th scope="col" className="w-2/5 px-2 py-2">Crop and unit</th>
          <th scope="col" className="px-2 text-right">{first}</th>
          {second && <th scope="col" className="px-2 text-right">{second}</th>}</tr>
      </thead>
      <tbody>{rows.map((r,i) => <tr key={i} className="border-b border-stone-100">
        <th scope="row" className="px-2 py-2 font-medium">{r.name} <span className="text-stone-600">· {r.unit}</span></th>
        <td className="px-2 text-right">{count(r.first)}</td>
        {second && <td className="px-2 text-right">{count(r.second)}</td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function Summary({ data, rolling }: { data: SummaryData; rolling: boolean }) {
  const { money: m, production, shortages, losses, shiftCount, waste, practice } = data;
  const top = [
    ["Order days", count(shortages?.days), "shortages"],
    ["Lines marked short", count(shortages?.lines.length), "shortages"],
    ["Trays lost", count(losses?.count), "losses"],
    ["Hours logged", m.hours == null ? (shiftCount === 0 ? "None logged" : "Unknown") : count(m.hours), "labor"],
  ];
  return <>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {top.map(([label,value,target]) => <a key={label} href={"#" + target}
        className="rounded-xl border border-stone-200 bg-white p-3 hover:border-farm-green">
        <span className="block text-stone-600">{label}</span>
        <strong className="block text-lg tabular-nums text-farm-green-dark sm:text-xl">{value}</strong>
      </a>)}
    </div>
    <section id="shortages" className={card}>
      <h2 className={heading}>Shortages by kitchen</h2>
      {!shortages ? <Missing name="Orders" /> : <>
        <p className={muted}>{shortages.days === 0 ? "No submitted orders for these dates." :
          shortages.affected + " of " + shortages.days + " order days had a shortage. All kitchens on the same date count as one day."}</p>
        {shortages.lines.length > 0 && <ul className="divide-y divide-stone-200">
          {shortages.lines.map(line => <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{line.kitchen}{line.event && line.kitchen.toLowerCase() !== "events" && " · Events"} · {line.name}</p>
              {line.reason && <p className={muted}>{line.reason}</p>}
              <Link prefetch={false} href={"/admin/orders/" + line.day}
                className="inline-flex min-h-11 items-center text-farm-green-dark underline">View {formatDateShort(line.day)} order</Link>
              {line.replacement && <p>Substitute · {line.replacement}</p>}
            </div>
            <div className="tabular-nums">
              <strong className="text-amber-900">{count(line.short)} {line.unit} short</strong>
              <p className={muted}>{count(line.requested)} {line.unit} ordered</p>
            </div>
          </li>)}
        </ul>}
        {shortages.lines.length > 0 && <p className={muted}>Each shortage uses the requested crop. Substitutes and extras stay separate.</p>}
      </>}
    </section>
    <section id="losses" className={card}>
      <h2 className={heading}>Waste and crop loss</h2>
      {!losses ? <Missing name="Tray losses" /> : losses.count === 0 ?
        <p>No trays recorded as lost this period.</p> :
        <ul className="divide-y divide-stone-200">{losses.groups.map((r,i) =>
          <li className="flex justify-between gap-3 py-2" key={i}>
            <div><strong>{r.name}</strong><p className={muted}>{r.reason}</p></div>
            <strong className="shrink-0 tabular-nums">{r.count} {r.count === 1 ? "tray" : "trays"}</strong>
          </li>)}</ul>}
      <h3 className="font-semibold">Produce discarded from storage</h3>
      {practice ? <p>Practice entries stay on the inventory page.</p> : !waste ? <Missing name="Storage waste" /> :
        !waste.length ? <p>No storage waste recorded this period.</p> :
        <ul className="divide-y divide-stone-200">{waste.map(w => <li key={w.key}
          className="flex flex-wrap justify-between gap-2 py-2"><span>{w.name}</span>
          <strong>{count(w.amount)} {w.unit.toUpperCase()}</strong></li>)}</ul>}
      <p className={muted}>Tray losses and storage waste are separate. Recounts, shortages and extras are excluded.</p>
      <Link prefetch={false} href="/admin/produce" className="inline-flex min-h-11 items-center font-semibold underline">Open produce inventory</Link>
    </section>
    <section id="labor" className={card}>
      <h2 className={heading}>Labor</h2>
      {shiftCount == null ? <Missing name="Shift records" /> : shiftCount === 0 ?
        <p>No shifts logged this period.</p> : <>
        <p>{shiftCount} {shiftCount === 1 ? "shift" : "shifts"} · {count(m.hours)} hours · {m.wages == null ? "Wages unknown" : money(m.wages) + " in wages"}</p>
        {!!m.missingRates && <p className={muted}>Missing hourly rates on {m.missingRates} of {shiftCount} shifts. Wage total withheld.</p>}
      </>}
      <p>Labor in the expense ledger · <strong>{money(m.laborExpense)}</strong></p>
      <p className={muted}>Only ledger expenses reduce the balance below. Pay calculated from shifts is shown separately.</p>
    </section>
    <ValueCosts data={data} rolling={rolling} />
    <section className={card}>
      <h2 className={heading}>Production by crop</h2>
      <p className={muted}>Manual entries and measured picks count as recorded harvests. A check mark alone uses the order quantity as an estimate.</p>
      <Quantities title="Planting harvests" rows={production.planting} first="Recorded" second="Estimated" />
      <Quantities title="Microgreen cuts" rows={production.trays} first="Recorded" />
      <p className={muted}>Deliveries may include those same harvests. Keep these quantities separate when reviewing totals.</p>
      <Quantities title="Delivered by pack" rows={production.delivered} first="Regular" second="Extras" />
    </section>
  </>;
}

export function ValueCosts({data, rolling, sample = false}: {
  data: Pick<SummaryData, "money" | "expenses" | "margins" | "kitchens">;
  rolling: boolean; sample?: boolean;
}) {
  const { money: m, expenses, margins, kitchens } = data;
  return <section id="value" className={card + " scroll-mt-24 [overflow-wrap:anywhere]"}>
      <h2 className={heading}>Value and costs</h2>
      {m.deliveryDays == null ? <Missing name="Deliveries" /> : m.deliveryDays === 0 && <p>No posted deliveries.</p>}
      {expenses == null ? <Missing name="Expenses" /> : expenses === 0 && <p>No expenses recorded.</p>}
      <dl className="space-y-2 tabular-nums">
        <div className="flex flex-wrap justify-between gap-x-3"><dt>Delivered value</dt><dd>{money(m.value)}</dd></div>
        <div className="flex flex-wrap justify-between gap-x-3"><dt>Recorded expenses</dt><dd>{money(m.cost)}</dd></div>
        <div className="flex flex-wrap justify-between gap-x-3 border-t border-stone-200 pt-2 font-semibold">
          <dt>Balance after expenses</dt><dd>{money(m.balance)}</dd>
        </div>
      </dl>
      <p className={muted}>Posted deliveries include extras once. The balance uses internal delivery value and recorded costs.
        Actual profit also depends on cash revenue and any unrecorded costs. Missing totals stay unknown.</p>
      <h3 className="border-t border-stone-200 pt-3 font-semibold">Delivered value by restaurant</h3>
      {kitchens && <ul className="divide-y divide-stone-200">{kitchens.map(k => <li key={k.id}
        className="flex flex-wrap justify-between gap-x-4 py-2 tabular-nums">
        <div><strong>{k.name}</strong><p className={muted}>{k.deliveries} {k.deliveries === 1 ? "delivery" : "deliveries"} · {k.days} {k.days === 1 ? "day" : "days"}</p></div>
        <strong>{money(k.value)}</strong></li>)}</ul>}
      <h3 className="border-t border-stone-200 pt-3 font-semibold">Monthly margin by crop</h3>
      {rolling ? <p>Choose a calendar month to see margins. Cost allocations cover a whole month.</p> :
        !margins ? <Missing name="Crop costs" /> : <>
          <p className={muted}>{margins.priced.length} of {margins.total} delivered crops have both value and allocated costs.
            {margins.unlinked > 0 && " Unlinked delivery lines excluded · " + margins.unlinked}</p>
          <ul className="divide-y divide-stone-200">{margins.priced.map(r =>
            <li key={r.id} className="flex flex-wrap justify-between gap-x-4 py-2 tabular-nums">
              <div><strong>{r.name}</strong>
                <p className={muted}>{money(r.value)} delivered less {money(r.direct)} in direct costs</p>
                <p className={muted}>{money(r.labor)} labor · {money(r.inputs)} other costs</p>
                {r.perFoot != null && <p className={muted}>{money(r.perFoot)} margin per sq ft</p>}</div>
              <strong className={r.margin < 0 ? "text-amber-900" : "text-farm-green-dark"}>{money(r.margin)}
                {r.percent != null && " · " + r.percent.toFixed(1) + "%"}</strong>
            </li>)}</ul>
          {margins.missing.length > 0 && <details>
            <summary className="cursor-pointer py-3 font-semibold">Missing costs or values · {margins.missing.length}</summary>
            <ul className="divide-y divide-stone-200">{margins.missing.map(r =>
              <li key={r.id} className="py-2"><strong>{r.name}</strong>
                <p className={muted}>Delivered {money(r.value)} · Direct costs {money(r.direct)}</p></li>)}</ul>
          </details>}
          <p className={muted}>Direct margins exclude overhead. Allocations do not change the farm balance above.</p>
          {!sample && <Link prefetch={false} href="/admin/operations?panel=costs" className="inline-flex min-h-11 items-center font-semibold underline">Review crop costs</Link>}
        </>}
    </section>;
}
