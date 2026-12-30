/**
 * Planting calendar — where a pick comes from, and what each planting has
 * given (build 3).
 *
 *  - The pick list shows where to pick an ordered crop: the plantings of it
 *    that are in harvest on the delivery date.
 *  - Ticking a line as picked records the ordered amount against one of
 *    those plantings (`planting_harvests`). A measurement confirms the yield.
 *  - The Crops report sets that against what the plan expected.
 *
 * Deliveries stay the money record — nothing here feeds a dollar figure.
 * Pure; tested in tests/lib/planting-harvest-record.test.ts.
 */

import { isMeasuredHarvest, validAmount } from "@/lib/yield-capture/measurement";
import { STATUS_RANK, harvestWindow, plantingLabel, plantingWhere, plantingWhereShort } from "./compute";
import type { GrowingDefaults } from "./growing";
import type { FieldLayout } from "./layout";
import { expectedYield } from "./supply";
import type { PlantingRow } from "./types";

/**
 * True when a planting can be picked on `date`: the date is inside its
 * harvest window, or it is marked as in harvest and not yet past its last
 * day by more than two weeks (a row still being picked after the plan said
 * it would be done). Cancelled and pulled-out plantings never are.
 */
export function isInHarvestOn(p: PlantingRow, date: string): boolean {
  if (p.status === "cancelled" || p.status === "terminated") return false;
  const window = harvestWindow(p);
  if (!window) return false;
  if (window.start <= date && date <= window.end) return true;
  return p.status === "harvesting" && date > window.end && daysBetween(window.end, date) <= 14;
}

function daysBetween(from: string, to: string): number {
  return Math.round((new Date(to + "T12:00:00Z").getTime() - new Date(from + "T12:00:00Z").getTime()) / 86_400_000);
}

/** The plantings of a catalog item that can be picked on `date`, the one that has been in harvest longest first. */
export function plantingsInHarvest(plantings: PlantingRow[], itemId: string, date: string): PlantingRow[] {
  return plantings
    .filter((p) => p.item_id === itemId && isInHarvestOn(p, date))
    .sort((a, b) => {
      // Marked as in harvest beats "the dates say so"; then the older harvest first — pick the old sowing out before the new one.
      const rank = (STATUS_RANK[b.status ?? "planned"] ?? 0) - (STATUS_RANK[a.status ?? "planned"] ?? 0);
      if (rank !== 0) return rank;
      return (harvestWindow(a)?.start ?? "").localeCompare(harvestWindow(b)?.start ?? "") || a.id.localeCompare(b.id);
    });
}

/** The planting a pick is recorded against: the first of `plantingsInHarvest`. Null when none is in harvest. */
export function pickPlanting(plantings: PlantingRow[], itemId: string, date: string): PlantingRow | null {
  return plantingsInHarvest(plantings, itemId, date)[0] ?? null;
}

export interface PickSource {
  /** Where to pick it, most likely place first ("Farm · Quadrant 1 · Rows 4-5"). Empty when nothing is in harvest. */
  where: string[];
  /** The same places in Spanish, for the crew's pick list ("Granja · Cuadrante 1 · Hileras 4-5"). */
  whereEs: string[];
  /** The same places written short, for a narrow list ("Q1 R4-5"). */
  whereShort: string[];
  /**
   * True when the calendar knows this crop (it has a planting of it on
   * record) and none of them is in harvest on the date: the kitchens ordered
   * something the plan says is not ready, or already over.
   */
  noneInHarvest: boolean;
}

/**
 * For each ordered catalog item: where it is picked on `date`. Items the
 * calendar has never had a planting of are left out — most of the catalog
 * (flowers, perennials, the planter boxes) is not planted through the
 * calendar, and saying "nothing in harvest" for those would be noise.
 */
export function pickSourcesByItem(plantings: PlantingRow[], itemIds: string[], date: string): Record<string, PickSource> {
  const known = new Set(plantings.filter((p) => p.status !== "cancelled" && p.item_id).map((p) => p.item_id as string));
  const out: Record<string, PickSource> = {};
  for (const itemId of new Set(itemIds)) {
    if (!known.has(itemId)) continue;
    const sources = plantingsInHarvest(plantings, itemId, date);
    const where = Array.from(new Set(sources.flatMap((p) => plantingWhere(p) ?? [])));
    const whereShort = Array.from(new Set(sources.flatMap((p) => plantingWhereShort(p) ?? plantingWhere(p) ?? [])));
    const whereEs = Array.from(new Set(sources.flatMap((p) => plantingWhere(p, "es") ?? [])));
    out[itemId] = { where, whereEs, whereShort, noneInHarvest: sources.length === 0 };
  }
  return out;
}

/**
 * "From Quadrant 1 · Row 4 · sown Nov 23" — where a line came from (build 10).
 * Place and sow date only: never notes, never a price. Null when the planting
 * has neither on record.
 */
export function traceLine(p: PlantingRow): string | null {
  const where = plantingWhere(p);
  const started = p.sow_date ?? p.transplant_date ?? null;
  const when = started
    ? `${p.sow_date ? "sown" : "planted"} ${new Date(started + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`
    : null;
  if (!where && !when) return null;
  return `From ${[where?.replace(/^Farm · /, ""), when].filter(Boolean).join(" · ")}`;
}

/** "Sown Nov 23" — all a chef is shown of where a line came from: when it was sown, never where. Null with no date on record. */
export function sownLine(p: PlantingRow): string | null {
  const started = p.sow_date ?? p.transplant_date ?? null;
  if (!started) return null;
  const day = new Date(started + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${p.sow_date ? "Sown" : "Planted"} ${day}`;
}

/** The planting each order line came from: the one its pick was recorded against, else the only one in harvest on the date. */
function linePlantings(
  lines: { id: string; itemId: string | null }[],
  plantings: PlantingRow[],
  records: Pick<HarvestRecord, "planting_id" | "order_item_id">[],
  date: string,
): Map<string, PlantingRow> {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const recorded = new Map(records.flatMap((r) => (r.order_item_id ? [[r.order_item_id, r.planting_id] as const] : [])));
  const out = new Map<string, PlantingRow>();
  for (const line of lines) {
    let planting = byId.get(recorded.get(line.id) ?? "") ?? null;
    if (!planting && line.itemId) {
      const candidates = plantingsInHarvest(plantings, line.itemId, date);
      planting = candidates.length === 1 ? candidates[0] : null;
    }
    if (planting) out.set(line.id, planting);
  }
  return out;
}

/** For the chef's order history: "Sown Nov 23" per line, where the planting is known. Sow date only. */
export function lineSowDates(
  lines: { id: string; itemId: string | null }[],
  plantings: PlantingRow[],
  records: Pick<HarvestRecord, "planting_id" | "order_item_id">[],
  date: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [lineId, planting] of linePlantings(lines, plantings, records, date)) {
    const text = sownLine(planting);
    if (text) out[lineId] = text;
  }
  return out;
}

/**
 * The trace for each order line: the planting its pick was recorded against,
 * or — for a line not picked yet — the planting in harvest on the delivery
 * date when there is exactly one. Two plantings in harvest and no record =
 * no trace; the site does not guess which row it came from.
 */
export function lineTraces(
  lines: { id: string; itemId: string | null }[],
  plantings: PlantingRow[],
  records: Pick<HarvestRecord, "planting_id" | "order_item_id">[],
  date: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [lineId, planting] of linePlantings(lines, plantings, records, date)) {
    const text = traceLine(planting);
    if (text) out[lineId] = text;
  }
  return out;
}

// ── What a planting has given ────────────────────────────────────────

/** One recorded harvest (a `planting_harvests` row). */
export interface HarvestRecord {
  field_estimate?: boolean | null;
  updated_at?: string;
  id: string;
  planting_id: string;
  harvested_on: string;
  quantity: number;
  unit: string;
  /** "pick" = written when a pick-list line was ticked; "manual" = entered on the planting. */
  source: string;
  /** The pick-list line it came from, when it came from one. */
  order_item_id: string | null;
  notes: string | null;
}

/**
 * Clean a harvest record entered or corrected by hand: an amount above zero,
 * a unit the catalog uses, a real date that is not in the future. With
 * `partial` only the keys sent are returned (a correction to the amount).
 */
export function sanitizeHarvestInput(
  body: unknown,
  opts: { units: readonly string[]; today: string; partial?: boolean },
): { values: { harvested_on?: string; quantity?: number; unit?: string; notes?: string | null }; error: string | null } {
  if (!body || typeof body !== "object") return { values: {}, error: "Harvest details are missing." };
  const b = body as Record<string, unknown>;
  const values: { harvested_on?: string; quantity?: number; unit?: string; notes?: string | null } = {};
  if ("quantity" in b || !opts.partial) {
    const n = typeof b.quantity === "number" ? b.quantity : Number(b.quantity);
    if (!validAmount(n)) return { values: {}, error: "Use a positive amount up to 1,000,000 with at most three decimal places." };
    values.quantity = n;
  }
  if ("unit" in b || !opts.partial) {
    const unit = typeof b.unit === "string" ? b.unit.trim().toLowerCase() : "";
    if (!opts.units.includes(unit)) return { values: {}, error: "That unit is not one the catalog uses." };
    values.unit = unit;
  }
  if ("harvested_on" in b || !opts.partial) {
    const day = typeof b.harvested_on === "string" ? b.harvested_on : "";
    const real = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(new Date(day + "T12:00:00Z").getTime());
    if (!real) return { values: {}, error: "Pick the day it was harvested." };
    if (day > opts.today) return { values: {}, error: "A harvest cannot be recorded for a day that has not come yet." };
    values.harvested_on = day;
  }
  if ("notes" in b) {
    const text = typeof b.notes === "string" ? b.notes.trim().slice(0, 500) : "";
    values.notes = text || null;
  }
  return { values, error: null };
}

export interface HarvestTotal {
  unit: string;
  quantity: number;
  picks: number;
}

/** What a planting's records add up to, by unit (largest first). */
export function harvestTotals(records: HarvestRecord[]): HarvestTotal[] {
  const byUnit = new Map<string, HarvestTotal>();
  for (const r of records) {
    const unit = (r.unit || "").toLowerCase();
    const entry = byUnit.get(unit) ?? { unit, quantity: 0, picks: 0 };
    entry.quantity += r.quantity;
    entry.picks += 1;
    byUnit.set(unit, entry);
  }
  return Array.from(byUnit.values()).sort((a, b) => b.picks - a.picks || a.unit.localeCompare(b.unit));
}

export interface PlantingYield {
  plantingId: string;
  label: string;
  where: string | null;
  /** The unit the estimate is in (the crop's yield unit); null when there is no estimate. */
  unit: string | null;
  /** What the plan expected over the whole harvest; null when it cannot be worked out. */
  expected: number | null;
  /** What was recorded in that unit. */
  picked: number;
  /** Recorded in other units — shown, never added in. */
  otherUnits: HarvestTotal[];
  picks: number;
  lastPick: string | null;
}

export interface CropYield {
  itemId: string | null;
  crop: string;
  unit: string | null;
  expected: number | null;
  picked: number;
  picks: number;
  plantings: PlantingYield[];
}

type YieldNumbers = Pick<GrowingDefaults, "yield_per_row_ft" | "yield_unit" | "harvest_window_days">;

/**
 * Estimate against actual, by planting and rolled up by crop. Only
 * plantings with something recorded, or with an estimate and a harvest that
 * has begun by `today`, are listed — a planting that is months from harvest
 * has nothing to compare yet. A crop's expected total only counts the
 * plantings that have an estimate.
 */
export function yieldReport(
  plantings: PlantingRow[],
  records: HarvestRecord[],
  crops: Map<string, YieldNumbers & { name: string }>,
  layout: FieldLayout,
  today: string,
): CropYield[] {
  const byPlanting = new Map<string, HarvestRecord[]>();
  for (const r of records) {
    if (r.harvested_on > today || !isMeasuredHarvest(r)) continue;
    byPlanting.set(r.planting_id, [...(byPlanting.get(r.planting_id) ?? []), r]);
  }

  const byCrop = new Map<string, CropYield>();
  for (const p of plantings) {
    if (p.status === "cancelled") continue;
    const mine = byPlanting.get(p.id) ?? [];
    const crop = p.item_id ? crops.get(p.item_id) : undefined;
    const estimate = crop ? expectedYield(p, crop, layout) : null;
    const begun = (harvestWindow(p)?.start ?? "9999") <= today;
    if (mine.length === 0 && !(estimate && begun)) continue;

    const totals = harvestTotals(mine);
    const unit = estimate?.unit ?? totals[0]?.unit ?? null;
    const row: PlantingYield = {
      plantingId: p.id,
      label: plantingLabel(p),
      where: plantingWhere(p),
      unit,
      expected: estimate ? estimate.total : null,
      picked: totals.find((t) => t.unit === unit)?.quantity ?? 0,
      otherUnits: totals.filter((t) => t.unit !== unit),
      picks: mine.length,
      lastPick: mine.reduce<string | null>((last, r) => (!last || r.harvested_on > last ? r.harvested_on : last), null),
    };
    const key = p.item_id ?? `name:${p.crop_name.trim().toLowerCase()}`;
    const entry = byCrop.get(key) ?? { itemId: p.item_id, crop: crop?.name ?? p.crop_name.trim(), unit, expected: null, picked: 0, picks: 0, plantings: [] };
    entry.plantings.push(row);
    entry.picks += row.picks;
    // Only amounts in the crop's unit add up.
    if (row.unit === entry.unit) {
      entry.picked += row.picked;
      if (row.expected !== null) entry.expected = (entry.expected ?? 0) + row.expected;
    }
    byCrop.set(key, entry);
  }
  for (const crop of byCrop.values()) crop.plantings.sort((a, b) => (b.lastPick ?? "").localeCompare(a.lastPick ?? "") || a.label.localeCompare(b.label));
  return Array.from(byCrop.values()).sort((a, b) => a.crop.localeCompare(b.crop));
}

/** Plantings whose first harvest falls in the next `days` days and that are not marked as in harvest yet. Soonest first. */
export function readySoon(plantings: PlantingRow[], today: string, days = 7): PlantingRow[] {
  return plantings
    .filter((p) => {
      if (p.status === "cancelled" || p.status === "terminated" || p.status === "harvesting") return false;
      const start = harvestWindow(p)?.start;
      return !!start && start >= today && daysBetween(today, start) <= days;
    })
    .sort((a, b) => (harvestWindow(a)?.start ?? "").localeCompare(harvestWindow(b)?.start ?? "") || a.crop_name.localeCompare(b.crop_name));
}
