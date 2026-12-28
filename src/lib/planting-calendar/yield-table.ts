/**
 * The table printed after the planting calendar: about how much each crop
 * should give in one calendar year, month by month, and in an average week
 * while it is being picked.
 *
 * It adds up the same estimate each planting carries on the calendar
 * (`estimateYield`, or the crop's own yield per foot), spread evenly over the
 * days the planting is picked, so a harvest that runs over New Year is split
 * between the years. A yearly crop follows its rule's `months`.
 * Pure; tested in tests/lib/planting-yield-table.test.ts.
 */

import { UNIT_TYPES } from "@/lib/constants";
import { addDaysISO } from "@/lib/utils";
import { diffDays, plantingSpan } from "./compute";
import type { GrowingDefaults } from "./growing";
import { isBackup, type FieldLayout } from "./layout";
import { expectedYield } from "./supply";
import type { DateSpan, PlantingRow } from "./types";
import { estimateYield, pickingDays, roughNumber, rowShare, yieldRuleFor, yieldTexts, type YieldAmount, type YieldRule } from "./yield-estimate";

export type CropYieldNumbers = Pick<GrowingDefaults, "yield_per_row_ft" | "yield_unit" | "harvest_window_days">;

export interface YieldTableNumbers {
  rules: YieldRule[];
  /** Crops with their own yield per foot, by catalog item id. */
  crops: Map<string, CropYieldNumbers>;
  layout: FieldLayout;
  /** Every planting, printed or not: who shares a row does not depend on what is printed. */
  all: PlantingRow[];
  year: number;
  /** The line a planting is counted on, when that is not its crop name. */
  nameOf?: (p: PlantingRow) => string;
  /** Count backup crops too. Left out by default, because only one of the two is planted. */
  withBackups?: boolean;
}

/** The containers behind the two units, by volume (Micheal, 2026-12-27). */
export const TO_GO_SIZES = "LG = large to-go, 38 oz by volume. SM = small to-go, 12 oz by volume.";

/** Printed with every yield (Micheal, 2026-12-27). */
export const YIELD_WARNING = "All yields are only estimates. It is nearly impossible for anyone to estimate them precisely.";

/**
 * About what each planting should give, in words, longest first, by planting
 * id. The calendar on screen and the printed one both read it from here. The
 * crop's own yield per foot wins where one is entered.
 */
export function plantingYields(plantings: PlantingRow[], { rules, crops, layout, all }: Pick<YieldTableNumbers, "rules" | "crops" | "layout" | "all">): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of plantings) {
    const crop = p.item_id ? crops.get(p.item_id) : undefined;
    const entered = crop ? expectedYield(p, crop, layout) : null;
    if (entered) {
      out.set(p.id, [`≈ ${roughNumber(entered.total)} ${UNIT_TYPES.find((u) => u.value === entered.unit)?.label ?? entered.unit}`]);
      continue;
    }
    const guess = estimateYield(p, rules, layout, rowShare(p, all));
    if (guess) out.set(p.id, yieldTexts(guess));
  }
  return out;
}

export interface YieldLine {
  /** What is counted: "flowers", "or flowers" (instead of the line above), "and side shoots" (as well as it). */
  what: string;
  year: number;
  /** January to December. Null when the months it is picked are not known. */
  months: number[] | null;
  /** Days in each month that it is picked. Null with no months. */
  days: number[] | null;
  /** An average week, counting only the weeks it is picked. Null with no months. */
  week: number | null;
}

export interface YieldTable {
  crops: { crop: string; lines: YieldLine[] }[];
  /** Crops in the rows that could not be counted, because a rate, the feet or a first-pick date is missing. */
  uncounted: string[];
  /** Crops in the rows whose rate is switched off for now. */
  leftOut: string[];
}

interface Sum {
  what: string;
  year: number;
  months: number[];
  days: Set<string>;
  dated: boolean;
}

const clip = (span: DateSpan, year: number): DateSpan | null => {
  const start = span.start > `${year}-01-01` ? span.start : `${year}-01-01`;
  const end = span.end < `${year}-12-31` ? span.end : `${year}-12-31`;
  return start <= end ? { start, end } : null;
};

function daysByMonth(days: Set<string>): number[] {
  const months = Array<number>(12).fill(0);
  for (const day of Array.from(days)) months[Number(day.slice(5, 7)) - 1]! += 1;
  return months;
}

/** Adds `perDay` for every day of the span that is in the year. */
function addDays(sum: Sum, span: DateSpan, perDay: (month: number) => number, year: number) {
  const inYear = clip(span, year);
  for (let day = inYear?.start; inYear && day && day <= inYear.end; day = addDaysISO(day, 1)) {
    const month = Number(day.slice(5, 7)) - 1;
    const amount = perDay(month);
    if (amount <= 0) continue;
    sum.year += amount;
    sum.months[month]! += amount;
    sum.days.add(day);
  }
}

export function yieldTable(plantings: PlantingRow[], numbers: YieldTableNumbers): YieldTable {
  const { rules, crops, layout, all, year, nameOf, withBackups } = numbers;
  const byCrop = new Map<string, { crop: string; sums: Map<string, Sum> }>();
  const uncounted = new Set<string>();
  const leftOut = new Set<string>();

  for (const p of plantings) {
    if (p.status === "cancelled" || (isBackup(p) && !withBackups)) continue;
    const span = plantingSpan(p);
    if (!span || !clip(span, year)) continue;

    const name = (nameOf?.(p) ?? p.crop_name).trim();
    const sumOf = (what: string): Sum => {
      const key = name.toLowerCase();
      const entry = byCrop.get(key) ?? { crop: name, sums: new Map<string, Sum>() };
      byCrop.set(key, entry);
      const sum = entry.sums.get(what) ?? { what, year: 0, months: Array<number>(12).fill(0), days: new Set<string>(), dated: true };
      entry.sums.set(what, sum);
      return sum;
    };

    const rule = yieldRuleFor(p, rules);
    const days = rule ? pickingDays(p, rule) : null;
    const own = p.item_id ? crops.get(p.item_id) : undefined;
    const entered = own ? expectedYield(p, own, layout) : null;
    if (entered && days) {
      const unit = UNIT_TYPES.find((u) => u.value === entered.unit)?.label ?? entered.unit;
      addDays(sumOf(unit), days, () => entered.total / (diffDays(days.start, days.end) + 1), year);
      continue;
    }

    // Left out on purpose, so it is not named as missing either.
    if (rule?.off && !entered) {
      if (p.location_rows) leftOut.add(name);
      continue;
    }

    const guess = entered || !rule ? null : estimateYield(p, rules, layout, rowShare(p, all));
    if (!guess || !rule || (!guess.yearly && !days)) {
      // Trays are counted once they have a row.
      if (p.location_rows) uncounted.add(name);
      continue;
    }

    const add = (a: YieldAmount, what: string) => {
      const sum = sumOf(what);
      if (guess.yearly) {
        const weights = rule.months;
        if (!weights) {
          sum.year += a.total;
          sum.dated = false;
          return;
        }
        const whole = Object.values(weights).reduce((s, n) => s + n, 0);
        const perDay = (month: number) => (a.total * (weights[month + 1] ?? 0)) / whole / new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        addDays(sum, { start: `${year}-01-01`, end: `${year}-12-31` }, perDay, year);
        return;
      }
      const window = diffDays(days!.start, days!.end) + 1;
      // A crop picked over and over stops at its last good week, which can come before it is pulled out.
      const picked = a.perWeek ? Math.min(window, Math.round((a.total / a.perWeek) * 7)) : window;
      addDays(sum, { start: days!.start, end: addDaysISO(days!.start, picked - 1) }, () => a.total / picked, year);
    };
    add(guess, guess.what);
    if (guess.or) add(guess.or, `or ${guess.or.what}`);
    if (guess.also) add(guess.also, `and ${guess.also.what}`);
  }

  return {
    crops: Array.from(byCrop.values())
      .map(({ crop, sums }) => ({
        crop,
        lines: Array.from(sums.values())
          .filter((s) => s.year > 0)
          .map((s) => ({
            what: s.what,
            year: s.year,
            months: s.dated ? s.months : null,
            days: s.dated ? daysByMonth(s.days) : null,
            week: s.dated ? s.year / Math.max(1, s.days.size / 7) : null,
          })),
      }))
      .filter((c) => c.lines.length > 0)
      .sort((a, b) => a.crop.localeCompare(b.crop)),
    uncounted: Array.from(uncounted).sort((a, b) => a.localeCompare(b)),
    leftOut: Array.from(leftOut).sort((a, b) => a.localeCompare(b)),
  };
}

/** One amount in the table, to two figures; a dash when there is nothing to pick. */
export function yieldCell(n: number): string {
  if (n <= 0) return "–";
  if (n < 1) return "<1";
  return Number(n.toPrecision(2)).toLocaleString("en-US");
}

/** The lines under the table that say how to read it. */
export function yieldTableNotes(table: YieldTable): string[] {
  return [
    "Amounts are rounded, so the months may not add up exactly to the year. Every row of a crop is added together, and each harvest is spread evenly over the days it is picked.",
    `“A week” is an average over the weeks the crop is being picked. “or” is picked instead of the line above; “and” comes off the same plants as well. ${TO_GO_SIZES}`,
    ...(table.uncounted.length > 0
      ? [`Some or all rows not counted, because the first-pick date or a yield rate is missing: ${table.uncounted.join(", ")}.`]
      : []),
  ];
}
