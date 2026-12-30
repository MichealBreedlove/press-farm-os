/**
 * Planting calendar — how much a planting should give (builds 19 and 20).
 *
 * Everything here rests on two numbers the farm enters on the catalog item
 * (build 4): what one foot of row gives over a harvest (`yield_per_row_ft`,
 * in `yield_unit`) and how many days that harvest lasts
 * (`harvest_window_days`). Where either is missing the answer is "not
 * known", never a guess.
 *
 *  - `expectedYield`   what a planting should give, and per week
 *  - `sizeFromTarget`  the other way round: "12 a week for 8 weeks" → feet
 *                      of row and how many sowings (build 20)
 *  - `weeklySupply`    the plan added up crop by crop, week by week, to set
 *                      against what the kitchens have been ordering (build 19)
 *
 * The yield is spread evenly over the days a planting is picked. That is a
 * simplification — a row does not give the same every day — and it is why
 * the figures are shown as "about".
 * Pure; tested in tests/lib/planting-supply.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { diffDays, harvestWindow, numberedCornRows, parseRows } from "./compute";
import type { GrowingDefaults } from "./growing";
import { feetPerRow, type FieldLayout, isBackup } from "./layout";
import type { DateSpan, PlantingRow } from "./types";

const positive = (n: number | null | undefined): number | null => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

type PlacedPlanting = Pick<PlantingRow, "bed_feet" | "quantity" | "quantity_unit" | "location_quadrant" | "location_rows">;

/**
 * Total feet of row a planting takes: the feet of each row times its rows.
 * In numbered rows with no feet entered it has each row whole (the row
 * length from the field layout). Outside the numbered rows only an amount
 * entered in row feet counts. Null when it cannot be known.
 */
export function plantingRowFeet(p: PlacedPlanting, layout: FieldLayout): number | null {
  const each = feetPerRow(p);
  const corn = numberedCornRows(p.location_quadrant, p.location_rows);
  // The ordinary Q3 layout cannot supply a length for these separate lanes.
  if (corn.length) return each === null ? null : each * corn.length;
  const rows = p.location_quadrant ? parseRows(p.location_rows) : [];
  if (rows.length > 0) {
    const perRow = each ?? layout.quadrants[p.location_quadrant as number]?.rowFeet ?? null;
    return perRow ? perRow * rows.length : null;
  }
  return each;
}

export interface ExpectedYield {
  /** Over the whole harvest, in `unit`. */
  total: number;
  unit: string;
  /** Days it is picked. */
  days: number;
  /** `total` spread evenly over those days, per seven days. */
  perWeek: number;
  /** Feet of row it was worked out from. */
  feet: number;
}

type YieldNumbers = Pick<GrowingDefaults, "yield_per_row_ft" | "yield_unit" | "harvest_window_days">;

/**
 * What a planting should give: its feet of row times the crop's yield per
 * foot. A foot of row gives what it gives however long the planting is
 * picked, so the total does not grow with a longer harvest window — only the
 * weekly figure changes. Null when the feet, the yield or the harvest days
 * are not known.
 */
export function expectedYield(p: PlantingRow, g: YieldNumbers, layout: FieldLayout): ExpectedYield | null {
  const perFoot = positive(g.yield_per_row_ft);
  const feet = plantingRowFeet(p, layout);
  if (!perFoot || !feet || !g.yield_unit) return null;
  const window = harvestWindow(p);
  const days = window ? diffDays(window.start, window.end) + 1 : positive(g.harvest_window_days);
  if (!days) return null;
  const total = feet * perFoot;
  return { total, unit: g.yield_unit, days, perWeek: (total / days) * 7, feet };
}

// ── Build 20: size a planting from what the kitchen needs ────────────

export interface SizeTarget {
  /** Amount wanted each week, in the crop's yield unit. */
  perWeek: number;
  /** For how many weeks. */
  weeks: number;
}

export interface SizedPlan {
  /** Sowings needed to cover the weeks, one harvest after another. */
  sowings: number;
  /** Days between sowings — one harvest length, so each takes over as the last runs out. */
  everyDays: number;
  /** Feet of row each sowing needs. */
  feetPerSowing: number;
  /** Days each sowing is picked. */
  harvestDays: number;
}

/**
 * "12 a week for 8 weeks" → how many sowings and how many feet of row each.
 * One sowing is picked for the crop's harvest length; when the weeks wanted
 * run longer, more sowings follow at that spacing. Feet are rounded up to a
 * whole foot. Null without the crop's yield per foot and harvest length.
 */
export function sizeFromTarget(g: YieldNumbers, target: SizeTarget): SizedPlan | null {
  const perFoot = positive(g.yield_per_row_ft);
  const harvestDays = positive(g.harvest_window_days);
  if (!perFoot || !harvestDays || !Number.isSafeInteger(harvestDays) || !positive(target.perWeek) || !positive(target.weeks)) return null;
  const daysWanted = Math.round(target.weeks * 7);
  const sowings = Math.max(1, Math.ceil(daysWanted / harvestDays));
  // expectedYield spreads a foot's production over the full picking window.
  // A shorter request still needs the same weekly rate until its last day.
  const feetPerSowing = Math.max(1, Math.ceil((target.perWeek * (harvestDays / 7)) / perFoot - 1e-9));
  if (!Number.isSafeInteger(sowings) || !Number.isSafeInteger(feetPerSowing) || daysWanted < 1) return null;
  return { sowings, everyDays: Math.round(harvestDays), feetPerSowing, harvestDays: Math.round(harvestDays) };
}

/**
 * Feet of row laid out over rows: at least the rows already chosen, more
 * when one row is not long enough. `feetEach` is rounded up to half a foot.
 */
export function splitOverRows(feet: number, rowFeet: number | null, rowsChosen: number): { rows: number; feetEach: number } {
  const needed = rowFeet && rowFeet > 0 ? Math.ceil(feet / rowFeet - 1e-9) : 1;
  const rows = Math.max(1, rowsChosen, needed);
  return { rows, feetEach: Math.ceil((feet / rows) * 2 - 1e-9) / 2 };
}

// ── Build 19: the plan, week by week ─────────────────────────────────

/** The Monday of the week a date falls in. */
export function weekStart(date: string): string {
  const dow = new Date(date + "T12:00:00Z").getUTCDay();
  return addDaysISO(date, -((dow + 6) % 7));
}

/** The Mondays of every week that touches `range`. */
export function weeksIn(range: DateSpan): string[] {
  const out: string[] = [];
  for (let d = weekStart(range.start); d <= range.end; d = addDaysISO(d, 7)) out.push(d);
  return out;
}

export interface SupplyCrop {
  itemId: string;
  name: string;
  unit: string;
}

export interface CropSupply extends SupplyCrop {
  /** Expected amount by week (keyed by that week's Monday); a week with none is left out. */
  byWeek: Record<string, number>;
  /** Plantings counted. */
  plantings: number;
}

export interface SupplyPlan {
  weeks: string[];
  crops: CropSupply[];
  /** Plantings in harvest inside the range that could not be counted, and why. */
  unknown: { plantingId: string; label: string; reason: "no catalog item" | "no yield per foot" | "no feet of row" }[];
}

/**
 * Expected supply by crop and week across `range`. A planting's total is
 * spread evenly over the days it is picked, and each week gets the share of
 * those days that fall in it. Plantings without the numbers to work that out
 * are listed in `unknown` — they are in harvest, the amount is just not
 * known — so an empty week is never read as "nothing coming".
 */
export function weeklySupply(
  plantings: PlantingRow[],
  crops: Map<string, SupplyCrop & YieldNumbers>,
  layout: FieldLayout,
  range: DateSpan,
): SupplyPlan {
  const weeks = weeksIn(range);
  const byCrop = new Map<string, CropSupply>();
  const unknown: SupplyPlan["unknown"] = [];
  for (const p of plantings) {
    if (p.status === "cancelled" || isBackup(p)) continue;
    const window = harvestWindow(p);
    if (!window || window.end < range.start || window.start > range.end) continue;
    const label = p.variety ? `${p.crop_name} · ${p.variety}` : p.crop_name;
    const crop = p.item_id ? crops.get(p.item_id) : undefined;
    if (!crop) {
      unknown.push({ plantingId: p.id, label, reason: "no catalog item" });
      continue;
    }
    const expected = expectedYield(p, crop, layout);
    if (!expected) {
      unknown.push({
        plantingId: p.id,
        label,
        reason: positive(crop.yield_per_row_ft) && crop.yield_unit ? "no feet of row" : "no yield per foot",
      });
      continue;
    }
    const perDay = expected.total / expected.days;
    const entry = byCrop.get(crop.itemId) ?? { itemId: crop.itemId, name: crop.name, unit: expected.unit, byWeek: {}, plantings: 0 };
    entry.plantings += 1;
    for (const week of weeks) {
      const from = week > window.start ? week : window.start;
      const weekEnd = addDaysISO(week, 6);
      const to = weekEnd < window.end ? weekEnd : window.end;
      if (from > to) continue;
      entry.byWeek[week] = (entry.byWeek[week] ?? 0) + perDay * (diffDays(from, to) + 1);
    }
    byCrop.set(crop.itemId, entry);
  }
  return { weeks, crops: Array.from(byCrop.values()).sort((a, b) => a.name.localeCompare(b.name)), unknown };
}

/** "about 12", "about 3.5", "under 1" — an expected amount, never to more places than it deserves. */
export function aboutAmount(n: number): string {
  if (n <= 0) return "0";
  if (n < 1) return "under 1";
  if (n < 10) return String(Math.round(n * 2) / 2).replace(/\.0$/, "");
  return String(Math.round(n));
}

// ── What the kitchens have been ordering ─────────────────────────────

/** One ordered line, reduced to what the comparison needs. */
export interface OrderedLine {
  itemId: string;
  /** The unit it was ordered in; null = the item's only unit. */
  unit: string | null;
  quantity: number;
  /** Delivery date. */
  date: string;
}

export interface CropDemand {
  /** Average ordered per week over `range`, in the crop's yield unit. */
  perWeek: number;
  /** Lines of the crop ordered in some other unit — they cannot be compared and are not in `perWeek`. */
  otherUnitLines: number;
}

/**
 * What the kitchens ordered of each crop, as an average per week over
 * `range`, counted only in the unit the crop's yield is in — a LG and an EA
 * cannot be added. A crop nobody ordered in the range has no entry.
 */
export function weeklyDemand(lines: OrderedLine[], yieldUnits: Map<string, string>, range: DateSpan): Map<string, CropDemand> {
  const weeks = Math.max(1, (diffDays(range.start, range.end) + 1) / 7);
  const out = new Map<string, CropDemand>();
  for (const line of lines) {
    const unit = yieldUnits.get(line.itemId);
    if (!unit || line.date < range.start || line.date > range.end || !(line.quantity > 0)) continue;
    const entry = out.get(line.itemId) ?? { perWeek: 0, otherUnitLines: 0 };
    if ((line.unit ?? unit) === unit) entry.perWeek += line.quantity / weeks;
    else entry.otherUnitLines += 1;
    out.set(line.itemId, entry);
  }
  return out;
}

/** True when a week's expected supply falls short of what the kitchens have been ordering (with a tenth of slack for rounding). */
export function isShortWeek(expected: number, demandPerWeek: number): boolean {
  return demandPerWeek > 0 && expected < demandPerWeek * 0.9;
}
