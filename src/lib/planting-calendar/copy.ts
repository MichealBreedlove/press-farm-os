/**
 * Planting calendar — copy a season (build 6). Next year's plan starts as
 * this year's: every planting that started in a stretch of dates comes back a
 * whole number of weeks later (52 by default, so each date lands on the same
 * weekday), as planned. Nothing is saved here — these are bodies for
 * POST /api/plantings. Pure; tested in tests/lib/planting-calendar-copy.test.ts.
 */

import { plantingSpan, shiftPlanting } from "./compute";
import type { DateSpan, PlantingRow } from "./types";

/** A year, kept to whole weeks so a Monday sowing is copied to a Monday. */
export const COPY_WEEKS = 52;
export const MAX_COPY_WEEKS = 156;
/** As many plantings as one save takes (see `plantingRowsFromBatch`). */
export const MAX_COPY_BATCH = 100;

export interface CopyOptions {
  /** Whole weeks later; clamped to 1 – 156. */
  weeks: number;
  /** False = the copies carry their place (farm, greenhouse) but no quadrant, rows or named ground. */
  keepRows: boolean;
  /** Whether the copies put their steps on the task list. */
  tasksOn: boolean;
}

export interface SeasonCopy {
  sourceId: string;
  /** The day the copy starts (its first date). */
  startsOn: string;
  /** True when the calendar already holds a planting of this crop and variety starting that day. */
  duplicate: boolean;
  /** A planting as it would be saved; dates, status and place already set. */
  planting: PlantingRow;
  /** The body for POST /api/plantings. */
  body: Record<string, unknown>;
}

/** The calendar year `today` falls in — the stretch offered first. */
export function defaultCopyRange(today: string): DateSpan {
  const year = today.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

export function clampCopyWeeks(weeks: number): number {
  if (!Number.isFinite(weeks)) return COPY_WEEKS;
  return Math.min(MAX_COPY_WEEKS, Math.max(1, Math.round(weeks)));
}

/**
 * Notes for the copy: what the original says about how it is grown, without
 * the sentences that record where a row came from ("Loaded 2026-12-07 from
 * the task list (migration 113).") — those are about the original only.
 */
export function copyNotes(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const kept = (notes.match(/[^.!?]+[.!?]*\s*/g) ?? [notes])
    .filter((sentence) => !/\(migration \d+\)/i.test(sentence))
    .join("")
    .trim();
  return kept || null;
}

function slotKey(p: Pick<PlantingRow, "crop_name" | "variety">, start: string): string {
  return `${p.crop_name.trim().toLowerCase()}|${(p.variety ?? "").trim().toLowerCase()}|${start}`;
}

/** One planting moved `weeks` later, as planned. */
export function copyOfPlanting(p: PlantingRow, opts: CopyOptions): { planting: PlantingRow; body: Record<string, unknown> } {
  const dates = shiftPlanting(p, clampCopyWeeks(opts.weeks) * 7);
  const place = opts.keepRows
    ? { location: p.location, location_place: p.location_place, location_quadrant: p.location_quadrant, location_rows: p.location_rows }
    : { location: null, location_place: p.location_place, location_quadrant: null, location_rows: null };
  const body = {
    crop_name: p.crop_name,
    variety: p.variety,
    category: p.category,
    item_id: p.item_id,
    planting_stock: p.planting_stock ?? "seeds",
    days_to_maturity: p.days_to_maturity,
    harvest_size: p.harvest_size ?? null,
    quantity: p.quantity,
    quantity_unit: p.quantity_unit ?? "plants",
    bed_feet: p.bed_feet ?? null,
    sow_date: dates.sow_date ?? null,
    transplant_date: dates.transplant_date ?? null,
    harvest_start: dates.harvest_start ?? null,
    harvest_end: dates.harvest_end ?? null,
    termination_date: dates.termination_date ?? null,
    ...place,
    notes: copyNotes(p.notes),
    status: "planned",
    tasks_on: opts.tasksOn,
  };
  return { planting: { ...p, ...body, id: `copy:${p.id}`, task_assignee_ids: [] }, body };
}

/**
 * The copies of every planting that started inside `range` (cancelled ones
 * are left behind), in the order they start. A copy is marked `duplicate`
 * when the calendar already holds a planting of the same crop and variety
 * starting the same day — one for one, so two sowings on one day are only
 * both duplicates once two such plantings exist. That is what makes running
 * the copy twice safe.
 */
export function seasonCopies(plantings: PlantingRow[], range: DateSpan, opts: CopyOptions): SeasonCopy[] {
  const taken = new Map<string, number>();
  for (const p of plantings) {
    if (p.status === "cancelled") continue;
    const start = plantingSpan(p)?.start;
    if (start) taken.set(slotKey(p, start), (taken.get(slotKey(p, start)) ?? 0) + 1);
  }
  const out: SeasonCopy[] = [];
  const sources = plantings
    .filter((p) => p.status !== "cancelled")
    .flatMap((p) => {
      const start = plantingSpan(p)?.start;
      return start && start >= range.start && start <= range.end ? [{ p, start }] : [];
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.p.crop_name.localeCompare(b.p.crop_name));
  for (const { p } of sources) {
    const { planting, body } = copyOfPlanting(p, opts);
    const startsOn = plantingSpan(planting)?.start;
    if (!startsOn) continue;
    const key = slotKey(planting, startsOn);
    const left = taken.get(key) ?? 0;
    if (left > 0) taken.set(key, left - 1);
    out.push({ sourceId: p.id, startsOn, duplicate: left > 0, planting, body });
  }
  return out;
}
