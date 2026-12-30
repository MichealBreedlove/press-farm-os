"use client";

import Link from "next/link";
import { Download, Printer } from "lucide-react";
import { onHandText, seedOrderCsv } from "@/lib/planting-calendar";
import type { SeedOrderLine } from "@/lib/planting-calendar";
import { SowingBreakdown } from "@/app/admin/supplies/SowingPrep";
import { cn } from "@/lib/utils";

interface Props {
  lines: SeedOrderLine[];
  todayIso: string;
  /** The last sow date the list looks at. */
  rangeEnd: string;
}

const toolButton =
  "min-h-[44px] px-3 rounded-xl text-sm text-farm-muted hover:bg-farm-cream hover:text-farm-dark inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40";

function day(iso: string, thisYear: number): string {
  const d = new Date(iso + "T12:00:00Z");
  const text = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return d.getUTCFullYear() === thisYear ? text : `${text} ’${String(d.getUTCFullYear()).slice(2)}`;
}

const count = (n: number) => n.toLocaleString("en-US");

/**
 * The seed order as a list: one line per crop and variety, first sowing
 * first. A line says what to order only when the seed on hand is counted in
 * seeds; otherwise it shows the need and what is on the shelf side by side.
 */
export function SeedOrderClient({ lines, todayIso, rangeEnd }: Props) {
  const thisYear = Number(todayIso.slice(0, 4));

  function downloadCsv() {
    // The byte-order mark makes Excel read the file as UTF-8.
    const blob = new Blob(["﻿" + seedOrderCsv(lines)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `seed-order-${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="Seed order">
      <div className="print-hide flex items-center justify-between gap-2 px-2 py-2 border-b border-farm-dark/5 bg-farm-cream/40">
        <Link href="/admin/crop-plan" className={toolButton}>
          Planting Calendar
        </Link>
        <div className="flex items-center">
          <button type="button" onClick={downloadCsv} disabled={lines.length === 0} className={toolButton}>
            <Download className="w-4 h-4" aria-hidden="true" /> CSV
          </button>
          <button type="button" onClick={() => window.print()} disabled={lines.length === 0} className={toolButton}>
            <Printer className="w-4 h-4" aria-hidden="true" /> Print
          </button>
        </div>
      </div>

      <h2 className="hidden print:block px-4 pt-3 pb-2 text-base font-semibold text-farm-dark">
        Seed order · sowings through {day(rangeEnd, thisYear)} · printed {day(todayIso, thisYear)}
      </h2>

      {lines.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-farm-muted">
          Nothing on the Planting Calendar is planned and still to be sown from seed through {day(rangeEnd, thisYear)}. Add next
          season&apos;s plantings there — or copy this year&apos;s forward — and what they need shows here.
        </p>
      ) : (
        <ul className="divide-y divide-farm-dark/5">
          {lines.map((line) => {
            const short = (line.toOrder ?? 0) > 0;
            return (
              <li key={line.key} className="px-4 py-3 print-break-avoid">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-farm-dark break-words">
                    {line.crop}
                    {line.variety ? <span className="font-normal"> · {line.variety}</span> : null}
                  </p>
                  <p className="text-[11px] text-farm-muted whitespace-nowrap pt-0.5">First sowing {day(line.earliestSow, thisYear)}</p>
                </div>
                <p className="text-xs text-farm-dark/80 mt-1">
                  {line.plantingIds.length} planting{line.plantingIds.length === 1 ? "" : "s"}
                  {line.seedsNeeded > 0 ? " · "+count(line.seedsNeeded)+" seeds"+(line.uncounted.length?" for counted sowings only":"") : ""}
                  {" · "}{line.lotChecks?.length ? "Exact match" : "On hand"} · {onHandText(line.onHand)}
                </p>
                <p
                  className={cn(
                    "mt-1 text-xs",
                    short ? "text-amber-800 font-medium" : line.toOrder === 0 ? "text-farm-green" : "text-farm-muted",
                  )}
                >
                  {line.toOrder === null
                    ? line.uncounted.length
                      ? "Review the sowings below before ordering."
                      : "Check the available lots, units and earlier reservations by hand."
                    : short
                      ? `Order about ${count(line.toOrder ?? 0)} seeds${line.uncounted.length > 0 ? ", plus the plantings below" : ""}.`
                      : "Enough on hand."}
                </p>
                {line.stockReview && <p className="font-semibold text-amber-900">{line.stockReview}</p>}
                {line.assigned && <div className="rounded-lg bg-farm-cream px-3 py-2 text-sm">
                  <p>Selected · {line.assigned.label}</p>
                  {line.assigned.review && <p className="font-semibold text-amber-900">{line.assigned.review}</p>}
                </div>}
                <SowingBreakdown rows={line.sowings}/>
                {line.lotChecks?.map(lot=><div className="mt-1 rounded-lg bg-amber-50 p-2 text-sm" key={lot.id}>
                  <p className="font-semibold">{lot.reason}</p>
                  <Link className="flex min-h-11 items-center underline" href={"/admin/seeds/"+lot.id} prefetch={false}>{lot.label}</Link>
                </div>)}
                {line.otherVarieties > 0 && (
                  <p className="mt-0.5 text-[11px] text-farm-muted">
                    {line.otherVarieties} other variet{line.otherVarieties === 1 ? "y" : "ies"} of {line.crop} on the shelf.
                  </p>
                )}
                {line.uncounted.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-farm-muted leading-snug">
                    Review · {Array.from(new Set(line.uncounted.map((u) => u.reason))).join("; ")} ({line.uncounted.length} planting
                    {line.uncounted.length === 1 ? "" : "s"}).
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="print-hide px-4 py-3 border-t border-farm-dark/5 text-[11px] text-farm-muted leading-snug">
        Planned sowings use recorded row feet or tray cells. Backup plans are excluded.
        Seed lots count toward the order in seeds, or when a seeds-per-unit conversion is recorded.
        Review unmeasured rows and missing conversions before purchasing.
      </p>
    </section>
  );
}
