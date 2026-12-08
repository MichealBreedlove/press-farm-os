"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { aboutAmount, isShortWeek, isoWeek, weekStart, weeklyDemand, weeklySupply } from "@/lib/planting-calendar";
import type { DateSpan, FieldLayout, OrderedLine, PlantingRow, SupplyPlan } from "@/lib/planting-calendar";
import { UNIT_TYPES } from "@/lib/constants";
import { addDaysISO, cn } from "@/lib/utils";
import { monthDay } from "./format";
import type { CatalogItem } from "./types";

interface Props {
  /** Every planting on the calendar that is not cancelled. */
  plantings: PlantingRow[];
  items: CatalogItem[];
  layout: FieldLayout;
  todayIso: string;
  /** What the kitchens ordered of the calendar's crops, and the days that covers. */
  orders: OrderedLine[];
  ordersSpan: DateSpan;
  onOpen: (plantingId: string) => void;
}

const WEEKS_AHEAD = 10;
const REASONS: Record<SupplyPlan["unknown"][number]["reason"], string> = {
  "no catalog item": "not tied to a catalog item",
  "no yield per foot": "no yield per foot of row on the crop",
  "no feet of row": "no feet of row on the planting",
};
const unitLabel = (unit: string) => UNIT_TYPES.find((u) => u.value === unit)?.label ?? unit;

/**
 * Expected amount by week (build 19): the plan added up crop by crop for the
 * next ten weeks, with what the kitchens have been ordering beside it, so a
 * week that will come up short shows before it arrives. Plantings in harvest
 * that cannot be counted are named underneath — an empty week must not read
 * as "nothing coming" when the amount is simply not known.
 */
export function SupplyWeeks({ plantings, items, layout, todayIso, orders, ordersSpan, onOpen }: Props) {
  const [open, setOpen] = useState(false);

  const { plan, demand } = useMemo(() => {
    const crops = new Map(
      items.map((i) => [
        i.id,
        { itemId: i.id, name: i.name, unit: i.yield_unit ?? "", yield_per_row_ft: i.yield_per_row_ft, yield_unit: i.yield_unit, harvest_window_days: i.harvest_window_days },
      ]),
    );
    const start = weekStart(todayIso);
    const plan = weeklySupply(plantings, crops, layout, { start, end: addDaysISO(start, WEEKS_AHEAD * 7 - 1) });
    const units = new Map(plan.crops.map((c) => [c.itemId, c.unit]));
    return { plan, demand: weeklyDemand(orders, units, ordersSpan) };
  }, [plantings, items, layout, todayIso, orders, ordersSpan]);

  const shortCrops = plan.crops.filter((c) => {
    const d = demand.get(c.itemId)?.perWeek ?? 0;
    return plan.weeks.some((w) => isShortWeek(c.byWeek[w] ?? 0, d));
  }).length;
  const unknownByReason = useMemo(() => {
    const out = new Map<string, { id: string; label: string }[]>();
    for (const u of plan.unknown) out.set(u.reason, [...(out.get(u.reason) ?? []), { id: u.plantingId, label: u.label }]);
    return Array.from(out.entries());
  }, [plan.unknown]);

  if (plan.crops.length === 0 && plan.unknown.length === 0) return null;
  const orderWeeks = Math.round((new Date(ordersSpan.end + "T12:00:00Z").getTime() - new Date(ordersSpan.start + "T12:00:00Z").getTime()) / 604_800_000);

  return (
    <section className="print-hide bg-white rounded-2xl border border-farm-dark/5 shadow-sm overflow-hidden" aria-label="Expected by week">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-farm-cream/40"
      >
        <span>
          <span className="block text-sm font-medium text-farm-dark">Expected by week</span>
          <span className={cn("block text-[11px] mt-0.5", shortCrops > 0 ? "text-amber-800" : "text-farm-muted")}>
            {plan.crops.length === 0
              ? `${plan.unknown.length} planting${plan.unknown.length === 1 ? "" : "s"} in harvest, none with an amount yet`
              : shortCrops > 0
                ? `${shortCrops} crop${shortCrops === 1 ? "" : "s"} under what the kitchens have been ordering`
                : `${plan.crops.length} crop${plan.crops.length === 1 ? "" : "s"}, the next ${WEEKS_AHEAD} weeks`}
          </span>
        </span>
        <ChevronDown className={cn("w-4 h-4 text-farm-muted flex-shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t border-farm-dark/5">
          {plan.crops.length > 0 ? (
            <div className="relative overflow-x-auto">
              <table className="min-w-full text-sm border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 bg-farm-cream/90 text-left text-[11px] font-semibold tracking-[0.12em] uppercase text-farm-muted px-3 py-2 border-b border-farm-dark/5 min-w-[7.5rem]">
                      Crop
                    </th>
                    {plan.weeks.map((w) => (
                      <th key={w} scope="col" className="bg-farm-cream/40 px-2 py-2 border-b border-farm-dark/5 text-right whitespace-nowrap">
                        <span className="block text-[11px] font-medium text-farm-dark">{monthDay(w)}</span>
                        <span className="block text-[10px] font-normal text-farm-muted">wk {isoWeek(w)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.crops.map((crop) => {
                    const d = demand.get(crop.itemId);
                    const perWeek = d?.perWeek ?? 0;
                    return (
                      <tr key={crop.itemId}>
                        <th scope="row" className="sticky left-0 z-10 bg-white text-left align-top px-3 py-2 border-b border-farm-dark/5 font-normal">
                          <span className="block text-sm font-medium text-farm-dark">{crop.name}</span>
                          <span className="block text-[11px] text-farm-muted">{unitLabel(crop.unit)}</span>
                          <span className="block text-[11px] text-farm-muted whitespace-nowrap">
                            {perWeek > 0 ? `ordered about ${aboutAmount(perWeek)} a week` : "not ordered lately"}
                          </span>
                          {(d?.otherUnitLines ?? 0) > 0 && (
                            <span className="block text-[11px] text-farm-muted whitespace-nowrap">
                              + {d?.otherUnitLines} order line{d?.otherUnitLines === 1 ? "" : "s"} in other units
                            </span>
                          )}
                        </th>
                        {plan.weeks.map((w) => {
                          const amount = crop.byWeek[w] ?? 0;
                          const short = isShortWeek(amount, perWeek);
                          return (
                            <td
                              key={w}
                              aria-label={short ? `${amount > 0 ? aboutAmount(amount) : "none"}, under what was ordered` : undefined}
                              className={cn(
                                "px-2 py-2 border-b border-farm-dark/5 text-right align-top tabular-nums whitespace-nowrap",
                                short ? "bg-amber-50 text-amber-800 font-medium" : amount > 0 ? "text-farm-dark" : "text-farm-muted",
                              )}
                            >
                              {amount > 0 ? aboutAmount(amount) : "—"}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 py-4 text-sm text-farm-muted">
              No crop in harvest over the next {WEEKS_AHEAD} weeks has a yield per foot of row yet. Enter one under Growing
              defaults and its weeks show here.
            </p>
          )}

          <div className="px-4 py-3 space-y-2">
            {plan.crops.length > 0 && (
              <p className="text-[11px] text-farm-muted leading-snug">
                Each planting&apos;s feet of row times the crop&apos;s yield per foot, spread evenly over the days it is picked
                — so these are about, not exact. A shaded week is under what the kitchens ordered on average over the last{" "}
                {orderWeeks} weeks ({monthDay(ordersSpan.start)} – {monthDay(ordersSpan.end)}), counted in the same unit.
              </p>
            )}
            {unknownByReason.map(([reason, list]) => (
              <div key={reason} className="space-y-1.5">
                <p className="text-[11px] text-farm-muted leading-snug">
                  <span className="text-farm-dark font-medium">In harvest but not counted</span> — {REASONS[reason as keyof typeof REASONS]}:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => onOpen(u.id)}
                      className="min-h-[32px] rounded-full border border-farm-dark/10 px-2.5 text-[11px] text-farm-green hover:bg-farm-cream"
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
