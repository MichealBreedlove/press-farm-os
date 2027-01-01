"use client";

import Link from "next/link";
import { formatDateTimePacific } from "@/lib/utils";
import { compareWeeks, followUp, weeklyCsv, type Weekly } from "@/lib/reports/weekly";

const date = (day: string) => new Date(day + "T12:00:00Z")
  .toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const range = (w: Weekly) => date(w.start) + (w.start.slice(0, 4) === w.end.slice(0, 4) ? "" : ", " + w.start.slice(0, 4)) + " – " + date(w.end) + ", " + w.end.slice(0, 4);
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
function show(n: number | null, unit: string, plus = false) {
  if (n === null) return "—";
  return (plus && n > 0 ? "+" : "") + (unit === "USD" ? money.format(n) : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
}

const control = "inline-flex min-h-11 items-center justify-center rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-farm-green-dark disabled:opacity-45";
type Entry = { report: Weekly; saved: boolean };
type Props = {
  current: Entry; prior: Entry;
  older?: string | null; newer?: string | null; live?: boolean;
  sample?: { older?: () => void; newer?: () => void };
};
const url = (start: string, live?: boolean) => "/admin/reports?section=weekly&week=" + start + (live ? "&live=1" : "");

export default function WeeklyReport({ current, prior, older, newer, live, sample }: Props) {
  const a = current.report, b = prior.report;
  const actions = followUp(a);
  const status = (entry: Entry) => sample ? "Sample" :
    (entry.saved ? "Saved " : "Calculated ") + formatDateTimePacific(entry.report.generated) + " PT";
  function download() {
    const blob = new Blob(["\ufeff", weeklyCsv(a, b)], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = (sample ? "sample-" : "") + "weekly-" + a.start + ".csv";
    link.href = href;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1500);
  }

  const Heading = sample ? "h2" : "h1";
  return <section className="min-w-0 space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="space-y-2">
      <Heading className="text-2xl font-semibold text-farm-green-dark">Weekly management report</Heading>
      <div aria-live="polite">
        <p className="text-lg font-semibold">{range(a)}</p>
        <p>{status(current)} · Compared with {range(b)} ({status(prior)})</p>
      </div>
      <p className="text-stone-600">Monday through Sunday, Pacific time. {sample ? "Fictional figures." :
        live ? "Recalculated from current records. Saved weeks stay unchanged." :
        "The farm saves each closed week automatically. Unsaved weeks use current records."}</p>
    </header>
    <div className="flex flex-wrap gap-2 print:hidden">
      {sample ? <>
        <button className={control} type="button" disabled={!sample.older} onClick={sample.older}>Previous week</button>
        <button className={control} type="button" disabled={!sample.newer} onClick={sample.newer}>Newer week</button>
      </> : <>
        {older && <Link prefetch={false} className={control} href={url(older, live)}>Previous week</Link>}
        {newer && <Link prefetch={false} className={control} href={url(newer, live)}>Newer week</Link>}
        <Link prefetch={false} className={control} href={url(a.start, !live)}>{live ? "View saved report" : "Check latest records"}</Link>
      </>}
      <button type="button" className={control} onClick={download}>Weekly CSV</button>
      <button type="button" className={control} onClick={() => window.print()}>Print report</button>
    </div>
    <section className="break-inside-avoid rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <h3 className="mb-1 text-base font-semibold">
        Follow-up for the manager</h3>
      {!actions.length ? <p>No follow-up items flagged for this week.</p> :
        <ul className="list-disc pl-5">{actions.map(action => <li key={action.label}>
          {sample ? action.label : <Link prefetch={false} className="inline-block py-2 underline" href={action.href}>{action.label}</Link>}
        </li>)}</ul>}
    </section>
    <div className="rounded-2xl border border-stone-200 bg-white p-3 sm:p-5">
      <table className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
        <caption className="pb-2 text-left text-base font-semibold text-farm-green-dark">Week over week</caption>
        <thead><tr><th className="w-[34%] text-left">Measure</th><th>{date(a.start)}</th><th>{date(b.start)}</th><th>Change</th></tr></thead>
        <tbody>{compareWeeks(a, b).map(m => <tr className="break-inside-avoid border-t border-stone-200" key={m.key}>
          <th scope="row" className="py-2 pr-1 text-left font-normal">{m.label}{m.unit === "hr" ? " (hr)" : ""}</th>
          <td className="font-semibold">{show(m.a, m.unit)}</td><td>{show(m.b, m.unit)}</td><td>{show(m.delta, m.unit, true)}</td>
        </tr>)}</tbody>
      </table>
      <p className="mt-3 text-xs text-stone-600">A dash means missing or incomplete figures. Delivery value includes extras once.
        Expenses and labor are shown separately. Task counts exclude cancellations and replacements.
        Field entries count records, including estimates.</p>
    </div>
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h3 className="text-base font-semibold text-farm-green-dark">Delivered to kitchens · {date(a.start)} – {date(a.end)}</h3>
      {!a.kitchens.length && <p className="mt-2">No posted deliveries this week.</p>}
      {a.kitchens.map((k, i) => <div key={i} className="mt-2 flex flex-wrap justify-between gap-2 border-t pt-2">
        <span>{k.name} · {k.deliveries} {k.deliveries === 1 ? "delivery" : "deliveries"}</span>
        <strong>{show(k.value, "USD")}</strong>
      </div>)}
    </section>
  </section>;
}
