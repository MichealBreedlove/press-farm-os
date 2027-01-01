"use client";

import Link from "next/link";
import { useState } from "react";
import { UNIT_TYPES } from "@/lib/constants";
import { estimateContribution, type ValueReport } from "@/lib/planning/finance";
import { formatCurrency } from "@/lib/utils";

const money = (n: number | null) => n === null ? "—" : formatCurrency(n);
const day = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
});
const unitName = new Map<string, string>(UNIT_TYPES.map(u => [u.value, u.description]));

function CropCost({ value, name }: { value: number; name: string }) {
  const [cost, setCost] = useState("");
  const estimate = estimateContribution(value, cost);
  const invalid = cost !== "" && estimate === null;
  return (
    <div className="mt-2 rounded-xl bg-stone-100 p-3">
      <label className="block font-medium">
        Total direct costs for {name} over these 28 days ($)
        <input type="text" inputMode="decimal" value={cost} placeholder="Enter an amount"
          autoComplete="off" aria-invalid={invalid} onChange={e => setCost(e.target.value)}
          className="mt-2 block min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base" />
      </label>
      <p role="status" className="mt-2 font-semibold">
        {invalid ? "Enter a nonnegative amount such as 12.50." :
          estimate === null ? "Include seed, supplies and direct labor." :
            <>Estimated value after direct costs · {money(estimate)}</>}
      </p>
      <p className="mt-1 text-stone-600">This estimate excludes overhead. Your entry stays on this screen and never changes farm records.</p>
    </div>
  );
}

export default function ValuePanel({ report, names, sample = false }: { sample?: boolean; report: ValueReport; names: Record<string, string> }) {
  const { current, previous, weeks, crops } = report;
  const [expanded, setExpanded] = useState(false);
  return (
    <section aria-label="Farm value" className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-800 [overflow-wrap:anywhere] sm:p-6">
      <header>
        <h2 className="text-xl font-semibold text-pf-green-700">Farm value</h2>
        <p className="mt-1 text-stone-600">All kitchens · {day(current.start)} – {day(current.end)} · 28 completed days</p>
      </header>
      <dl className="grid gap-2 tabular-nums sm:grid-cols-3">
        {([["delivered", "Delivered value"], ["expenses", "Recorded expenses"], ["difference", "Value less expenses"]] as const).map(([key, label]) => (
          <div key={key} className="min-w-0 rounded-xl bg-stone-50 p-3">
            <dt className="font-medium">{label}</dt>
            <dd className="text-xl font-semibold text-pf-green-700">{money(current[key])}</dd>
            <dd className="text-stone-600">Prior 28 days · {money(previous[key])}</dd>
          </div>
        ))}
      </dl>
      <p className="text-stone-600">
        Includes logged and finalized deliveries. Costs are recorded farm-wide, so profit by crop is unknown.
        {" "}A dash means records are missing or incomplete.{" "}
        {!sample && <Link prefetch={false} href="/admin/reports?section=production-value" className="font-medium text-pf-green-700 underline underline-offset-2">See self-harvest value separately</Link>}
      </p>
      <details className="border-y border-stone-200">
        <summary className="cursor-pointer py-3 font-medium">Compare the last four weeks</summary>
        <table className="mb-3 w-full table-fixed text-right tabular-nums">
          <thead><tr>
            <th scope="col" className="text-left">Week of</th>
            <th scope="col">Delivered</th>
            <th scope="col">Expenses</th>
          </tr></thead>
          <tbody>{weeks.map(w => (
            <tr key={w.start} className="border-t border-stone-100">
              <th scope="row" className="py-2 text-left font-medium">{day(w.start)}</th>
              <td>{money(w.delivered)}</td><td>{money(w.expenses)}</td>
            </tr>
          ))}</tbody>
        </table>
      </details>
      <div>
        <h3 className="font-semibold">Delivered value by crop</h3>
        {crops.length === 0 && <p className="mt-1 text-stone-600">No crop deliveries recorded in either period.</p>}
        <ul className="divide-y divide-stone-100">
          {crops.slice(0, expanded ? crops.length : 5).map(crop => {
            const name = names[crop.itemId] ?? "Unnamed crop";
            return (
              <li key={crop.itemId} className="py-3">
                <div className="flex flex-wrap justify-between gap-1 font-semibold">
                  <span>{name}</span><span className="tabular-nums">{money(crop.value)}</span>
                </div>
                <div className="mt-1 flex flex-wrap justify-between gap-1 text-stone-600">
                  <span>{crop.quantities.map(([unit, qty]) =>
                    qty.toLocaleString("en-US") + " " + (unitName.get(unit) ?? unit)).join(" · ")}</span>
                  <span>Prior 28 days · {money(crop.previous)}</span>
                </div>
                {crop.value !== null && (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-3 font-medium text-pf-green-700">
                      Estimate after costs<span className="sr-only"> for {name}</span>
                    </summary>
                    <CropCost key={current.end} name={name} value={crop.value} />
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        {crops.length > 5 && (
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
            className="min-h-11 w-full rounded-lg border border-stone-300 font-medium text-pf-green-700">
            {expanded ? "Show first five crops" : "Show all " + crops.length + " crops"}
          </button>
        )}
      </div>
    </section>
  );
}
