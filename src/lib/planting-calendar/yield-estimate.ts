/**
 * Planting calendar — "about how much will this planting bring in?", for
 * every planting, in the words the kitchen counts in: flowers, heads, roots.
 *
 * The rates are estimates and live in the database (`farm_settings`, key
 * `yield_estimates`), not here: this repo is public and some crops are not.
 * Each rate names the crops it covers and says how the crop gives:
 *
 *  - "once"    one harvest (radish, a head of lettuce) or a fixed crop over
 *              the season (tomatoes): the total does not depend on the dates
 *  - "weekly"  picked over and over (flowers, basil): the total grows with
 *              the weeks between first pick and pull-out, up to `maxWeeks`,
 *              after which the plants are assumed worn out
 *  - "yearly"  a perennial that stays put (lavender): the figure is one year's
 *
 * Nothing is stored on the planting, so the figure always follows its rows,
 * its plants and its dates. A crop with its own yield per foot entered under
 * Growing defaults uses that instead (`expectedYield`).
 * Pure; tested in tests/lib/planting-yield-estimate.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { cornFieldRows } from "@/lib/tasks/location";
import { diffDays, fieldSpan, harvestWindow, parseRows, plantingSpan } from "./compute";
import type { FieldLayout } from "./layout";
import { feetPerRow, isBackup, lineFactor } from "./layout";
import { plantingRowFeet } from "./supply";
import type { DateSpan, PlantingRow } from "./types";

/** A best guess and the range it could fall in. */
export type YieldRange = [mid: number, low: number, high: number];

export interface YieldRate {
  /** What is counted, plural: "flowers", "heads", "lb". */
  what: string;
  gives: "once" | "weekly" | "yearly";
  per: "foot" | "plant";
  rate: YieldRange;
}

export interface YieldRule extends YieldRate {
  /** Any of these words in the crop name. */
  crop: string[];
  /** And, when given, any of these in the crop name or variety. */
  variety?: string[];
  /** Plants in a foot of row: turns feet into plants when no plant count is entered. */
  plantsPerFoot?: number;
  /** Weeks a planting keeps giving before it is worn out. */
  maxWeeks?: number;
  /** Days from going in the ground to first pick, for a planting with no first-pick date. */
  firstPickDays?: number;
  /** Say how many plants it comes from beside the amount, for leaves picked off standing plants. */
  showPlants?: boolean;
  /** What the same plants give instead, when picking one costs the other (pods or flowers). */
  or?: YieldRate;
  /** Something else picked off the same plants. */
  also?: YieldRate;
  /** How a yearly crop's year falls over the months, "1" to "12" to a weight; months left out give nothing. */
  months?: Record<string, number>;
  /** Left out of every estimate for now, with the rate kept for when it comes back. */
  off?: boolean;
  /** Where the rate comes from, in plain words. */
  basis?: string;
}

export interface YieldAmount {
  what: string;
  total: number;
  low: number;
  high: number;
  /** Per week of picking; null when it all comes at once or is a yearly figure. */
  perWeek: number | null;
}

export interface YieldEstimate extends YieldAmount {
  or: YieldAmount | null;
  also: YieldAmount | null;
  /** Weeks counted, for a crop picked over and over. */
  weeks: number | null;
  yearly: boolean;
  /** Numbered rows the amount is spread over; the calendar draws the planting in each. */
  rows: number;
  feet: number | null;
  /** Above 1 when a row is extra wide and holds more planting lines than a normal one. */
  lineFactor: number;
  plants: number | null;
  showPlants: boolean;
  basis: string | null;
}

const isNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const isWords = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((w) => typeof w === "string" && w.trim() !== "");

function isRate(v: unknown): v is YieldRate {
  const r = v as Partial<YieldRate> | null;
  return (
    !!r &&
    typeof r === "object" &&
    typeof r.what === "string" &&
    (r.gives === "once" || r.gives === "weekly" || r.gives === "yearly") &&
    (r.per === "foot" || r.per === "plant") &&
    Array.isArray(r.rate) &&
    r.rate.length === 3 &&
    r.rate.every((n) => isNumber(n) && n > 0)
  );
}

function isMonths(v: unknown): v is Record<string, number> {
  const list = v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v) : [];
  return list.length > 0 && list.every(([m, n]) => /^([1-9]|1[0-2])$/.test(m) && isNumber(n) && n > 0);
}

/** The saved rules; a rule that does not read is dropped, and nothing saved means no estimates. */
export function parseYieldRules(value: string | null | undefined): YieldRule[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list)) return [];
    return list.filter((r): r is YieldRule => {
      if (!isRate(r)) return false;
      const rule = r as YieldRule;
      return (
        isWords(rule.crop) &&
        (rule.variety === undefined || isWords(rule.variety)) &&
        (rule.or === undefined || isRate(rule.or)) &&
        (rule.also === undefined || isRate(rule.also)) &&
        (rule.months === undefined || isMonths(rule.months)) &&
        (rule.off === undefined || typeof rule.off === "boolean") &&
        [rule.plantsPerFoot, rule.maxWeeks, rule.firstPickDays].every((n) => n === undefined || (isNumber(n) && n > 0))
      );
    });
  } catch {
    return [];
  }
}

/** The first rule that names the planting's crop (and variety, when the rule asks for one). */
export function yieldRuleFor(p: Pick<PlantingRow, "crop_name" | "variety">, rules: YieldRule[]): YieldRule | null {
  const crop = p.crop_name.toLowerCase();
  const all = `${crop} ${(p.variety ?? "").toLowerCase()}`;
  return (
    rules.find((r) => r.crop.some((w) => crop.includes(w.toLowerCase())) && (!r.variety || r.variety.some((w) => all.includes(w.toLowerCase())))) ??
    null
  );
}

/** Feet of row, with the Corn Field's numbered rows taken as long as the rest of its quadrant's. */
export function rowFeetOf(p: PlantingRow, layout: FieldLayout): number | null {
  const corn = cornFieldRows(p.location_rows);
  if (!corn || !p.location_quadrant) return plantingRowFeet(p, layout);
  const each = feetPerRow(p) ?? layout.quadrants[p.location_quadrant]?.rowFeet ?? null;
  const rows = parseRows(corn).length;
  return each && rows > 0 ? each * rows : null;
}

/** The days it is picked: its own dates, or a first pick worked out from when it went in the ground. */
export function pickingDays(p: PlantingRow, rule: YieldRule): DateSpan | null {
  const known = harvestWindow(p);
  if (known) return known;
  const start = fieldSpan(p)?.start;
  const end = plantingSpan(p)?.end;
  if (!start || !end || !rule.firstPickDays) return null;
  const first = addDaysISO(start, rule.firstPickDays);
  return first <= end ? { start: first, end } : null;
}

/**
 * How many plantings split the planting's rows: those put in the same rows
 * on the same day with no feet entered (three kales in one row are a third
 * each). A backup crop is planted instead of the other, not beside it.
 */
export function rowShare(p: PlantingRow, all: PlantingRow[]): number {
  const start = fieldSpan(p)?.start;
  if (!start || !p.location_rows || feetPerRow(p) !== null || isBackup(p)) return 1;
  const others = all.filter(
    (o) =>
      o.id !== p.id &&
      o.status !== "cancelled" &&
      !isBackup(o) &&
      feetPerRow(o) === null &&
      o.location_quadrant === p.location_quadrant &&
      o.location_rows === p.location_rows &&
      fieldSpan(o)?.start === start,
  );
  return others.length + 1;
}

/**
 * About what a planting should give; null when no rule covers it, its rule is off, or its rows
 * or dates are not known yet. `share` = how many plantings split its rows.
 */
export function estimateYield(p: PlantingRow, rules: YieldRule[], layout: FieldLayout, share = 1): YieldEstimate | null {
  if (p.status === "cancelled") return null;
  const rule = yieldRuleFor(p, rules);
  if (!rule || rule.off) return null;

  const wholeFeet = rowFeetOf(p, layout);
  const feet = wholeFeet === null ? null : wholeFeet / Math.max(1, share);
  const wide = lineFactor(p);
  const lineFeet = feet === null ? null : feet * wide;
  const counted = p.quantity_unit === "plants" && isNumber(p.quantity) && p.quantity > 0 ? p.quantity : null;
  const plants = counted ?? (lineFeet && rule.plantsPerFoot ? lineFeet * rule.plantsPerFoot : null);

  const days = pickingDays(p, rule);
  const span = days ? (diffDays(days.start, days.end) + 1) / 7 : null;
  const weeks = span === null ? null : Math.min(span, rule.maxWeeks ?? span);

  const amount = (r: YieldRate): YieldAmount | null => {
    const size = r.per === "plant" ? plants : lineFeet;
    const times = r.gives === "weekly" ? weeks : 1;
    if (!size || !times) return null;
    const [mid, low, high] = r.rate;
    return {
      what: r.what,
      total: mid * size * times,
      low: low * size * times,
      high: high * size * times,
      perWeek: r.gives === "weekly" ? mid * size : null,
    };
  };

  const main = amount(rule);
  if (!main) return null;
  return {
    ...main,
    or: rule.or ? amount(rule.or) : null,
    also: rule.also ? amount(rule.also) : null,
    weeks: rule.gives === "weekly" ? weeks : null,
    yearly: rule.gives === "yearly",
    rows: parseRows(cornFieldRows(p.location_rows) ?? p.location_rows).length,
    feet,
    lineFactor: wide,
    plants: plants === null ? null : Math.round(plants),
    showPlants: rule.showPlants === true,
    basis: rule.basis ?? null,
  };
}

/** An estimate to two figures — 1,455 reads as "1,500" — so it never looks counted. */
export function roughNumber(n: number): string {
  if (n < 1) return "under 1";
  if (n < 10) return String(Math.round(n));
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return (Math.round(n / step) * step).toLocaleString("en-US");
}

/**
 * "≈ 1,500 flowers"; "or 900 pods" when it is one or the other, "+ 900 pods"
 * when the same plants give both, and
 * "from 110 plants" when the rule asks for the plants to be named. A planting
 * in several rows is counted per row ("≈ 1,500 flowers a row × 2 rows"),
 * because the calendar draws it once in each of them.
 */
export function yieldText(e: YieldEstimate): string {
  return yieldTexts(e)[0]!;
}

/** The same words, longest first: all of it, then only the first amount for a place with little room. */
export function yieldTexts(e: YieldEstimate): string[] {
  const each = Math.max(1, e.rows);
  const or = e.or ? ` or ${roughNumber(e.or.total / each)} ${e.or.what}` : "";
  const also = e.also ? ` + ${roughNumber(e.also.total / each)} ${e.also.what}` : "";
  const from = e.showPlants && e.plants ? ` from ${roughNumber(e.plants / each)} plants` : "";
  const main = `≈ ${roughNumber(e.total / each)} ${e.what}`;
  const a = `${e.yearly ? " a year" : ""}${each > 1 ? " a row" : ""}`;
  return Array.from(new Set([`${main}${or}${also}${from}${a}${each > 1 ? ` × ${each} rows` : ""}`, `${main}${or}${also}${a}`, `${main}${a}`]));
}
