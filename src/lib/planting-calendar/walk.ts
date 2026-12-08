/**
 * Planting calendar — the field walk (build 7). Walking the rows with a
 * phone: what is in each row today, one tap to record what happened, and a
 * quick way to put ground that is already planted onto the calendar.
 * Pure; tested in tests/lib/planting-calendar-walk.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import {
  DEFAULT_HARVEST_DAYS,
  STATUS_RANK,
  diffDays,
  fieldSpan,
  isIsoDate,
  nextAction,
  parseRows,
  plantingEvents,
  plantingSegments,
} from "./compute";
import { parseRowLaneKey, rowUseOn, type FieldLayout, type RowUse } from "./layout";
import { STAGE_META } from "./meta";
import type { LaneGroup, MilestoneKind, PlantingRow, StageKey } from "./types";

/** How far ahead a step puts a planting on the walk before it is in the row. */
export const WALK_HORIZON_DAYS = 14;

/** One place to stop: a numbered row, or a named piece of ground. */
export interface WalkStop {
  /** The lane key ("q1:r4", "area:garlic field"). */
  key: string;
  label: string;
  quadrant: number | null;
  row: number | null;
  /** What is there today, or has a step due soon, in sow-date order. */
  plantings: PlantingRow[];
  /** Feet of the row in use today; null for ground outside the numbered rows. */
  use: RowUse | null;
}

export interface WalkGroup {
  key: string;
  label: string;
  stops: WalkStop[];
}

/**
 * True when a planting belongs on today's walk: it is in the ground, or its
 * next step is late or due within the horizon (a tray start about to go out,
 * a sowing planned for next week, a row past its last day that nobody marked
 * as pulled). Pulled-out and cancelled plantings are not.
 */
export function isOnTheWalk(p: PlantingRow, today: string, horizonDays = WALK_HORIZON_DAYS): boolean {
  if (p.status === "cancelled" || p.status === "terminated") return false;
  const span = fieldSpan(p);
  if (span && span.start <= today && today <= span.end) return true;
  const next = nextAction(p, today);
  return !!next && next.inDays <= horizonDays;
}

/**
 * The farm in walking order: every numbered row of every quadrant (empty
 * ones too — that is where "Add what's here" goes), then ground outside the
 * rows that has something in it.
 */
export function walkGroups(
  plantings: PlantingRow[],
  groups: LaneGroup[],
  layout: FieldLayout,
  today: string,
  horizonDays = WALK_HORIZON_DAYS,
): WalkGroup[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const use = rowUseOn(plantings, groups, layout, today);
  const out: WalkGroup[] = [];
  for (const group of groups) {
    const stops: WalkStop[] = [];
    for (const lane of group.lanes) {
      const here = lane.plantingIds
        .flatMap((id) => byId.get(id) ?? [])
        .filter((p) => isOnTheWalk(p, today, horizonDays))
        .sort((a, b) => (a.sow_date ?? a.transplant_date ?? "").localeCompare(b.sow_date ?? b.transplant_date ?? ""));
      const row = lane.isRow ? parseRowLaneKey(lane.key) : null;
      if (!row && here.length === 0) continue;
      stops.push({
        key: lane.key,
        label: lane.label,
        quadrant: row?.quadrant ?? null,
        row: row?.row ?? null,
        plantings: here,
        use: row ? (use[lane.key] ?? null) : null,
      });
    }
    if (stops.length > 0) out.push({ key: group.key, label: group.label, stops });
  }
  return out;
}

export interface WalkStage {
  kind: "planned" | StageKey | "over";
  label: string;
}

/** Where a planting stands today, in a word: not started, in trays, growing, harvest, still in the row, or past its last day. */
export function stageOn(p: PlantingRow, today: string): WalkStage {
  if ((STATUS_RANK[p.status ?? "planned"] ?? 0) === 0) return { kind: "planned", label: "Not started" };
  const segments = plantingSegments(p);
  const first = segments[0];
  const last = segments[segments.length - 1];
  if (!first || !last) return { kind: "growing", label: STAGE_META.growing.label };
  if (today < first.start) return { kind: "planned", label: "Not started" };
  if (today > last.end) return { kind: "over", label: "Past its last day" };
  const now = segments.find((s) => s.start <= today && today <= s.end) ?? last;
  return { kind: now.stage, label: STAGE_META[now.stage].label };
}

const DATE_ORDER = ["sow_date", "transplant_date", "harvest_start", "harvest_end", "termination_date"] as const;
const FIRST_DATE: Record<MilestoneKind, number> = { sow: 0, transplant: 1, harvest_start: 2, pull: 3 };

/**
 * "Push a week": the next step moves to `days` after its date — or after
 * today, when it is already late, so a late sowing pushed a week is due a
 * week from now, not still late. Every later date moves by the same amount;
 * steps already done keep their dates.
 */
export function pushDates(p: PlantingRow, days: number, today: string): Partial<PlantingRow> {
  const next = plantingEvents(p).find((e) => !e.done);
  if (!next) return {};
  const from = next.date < today ? today : next.date;
  const shift = diffDays(next.date, addDaysISO(from, days));
  const out: Partial<PlantingRow> = {};
  for (const field of DATE_ORDER.slice(FIRST_DATE[next.kind])) {
    const value = p[field];
    if (isIsoDate(value)) out[field] = addDaysISO(value, shift);
  }
  return out;
}

/**
 * "Extend harvest": the last harvest day moves `days` later — counted from
 * today when that day has already passed, since the row is plainly still
 * being picked. A pull date on or after the old last day moves by the same
 * amount. A harvest with no end on record gets the calendar's default length
 * first.
 */
export function extendHarvest(p: PlantingRow, days: number, today: string): Partial<PlantingRow> {
  if (!isIsoDate(p.harvest_start)) return {};
  const end = isIsoDate(p.harvest_end) ? p.harvest_end : addDaysISO(p.harvest_start, DEFAULT_HARVEST_DAYS);
  const newEnd = addDaysISO(end < today ? today : end, days);
  const out: Partial<PlantingRow> = { harvest_end: newEnd };
  if (isIsoDate(p.termination_date) && p.termination_date >= end) {
    out.termination_date = addDaysISO(p.termination_date, diffDays(end, newEnd));
  }
  return out;
}

/** The step a one-tap button records, and what moving a week means for this planting right now. */
export function walkActions(p: PlantingRow, today: string): { next: MilestoneKind | null; shift: "push" | "extend" | null } {
  const next = nextAction(p, today)?.kind ?? null;
  if (!next) return { next: null, shift: null };
  return { next, shift: next === "pull" ? (isIsoDate(p.harvest_start) ? "extend" : "push") : "push" };
}

export interface FoundOnWalk {
  cropName: string;
  itemId: string | null;
  category: string;
  /** Roughly when it went in the ground. */
  sowDate: string;
  quadrant: number;
  row: number;
  /** Feet of the row it takes; null = the whole row. */
  feet: number | null;
  /** The catalog's days to maturity, when it has one. */
  daysToMaturity: number | null;
  /** How many days the catalog says the crop is picked; without it, `FOUND_HARVEST_DAYS`. */
  harvestDays?: number | null;
  today: string;
}

/** How long a harvest found on a walk is assumed to last when the catalog does not say. */
export const FOUND_HARVEST_DAYS = 30;

/**
 * "Add what's here": a planting that is already in the ground. It is
 * recorded as sown where it stands. With days to maturity in the catalog it
 * gets a harvest window; if that window would already be over — it is plainly
 * still there — the harvest runs two more weeks from today. Without days to
 * maturity it has no harvest dates, and nothing is promised to the kitchens.
 * Its steps stay off the task list: the work that put it there is done.
 * Returns a body for POST /api/plantings.
 */
export function plantingFoundOnWalk(input: FoundOnWalk): Record<string, unknown> {
  const dtm = input.daysToMaturity && input.daysToMaturity > 0 ? input.daysToMaturity : null;
  const harvestStart = dtm ? addDaysISO(input.sowDate, dtm) : null;
  const picked = input.harvestDays && input.harvestDays > 0 ? Math.round(input.harvestDays) : FOUND_HARVEST_DAYS;
  let harvestEnd = harvestStart ? addDaysISO(harvestStart, picked) : null;
  const picking = !!harvestStart && harvestStart <= input.today;
  if (picking && harvestEnd && harvestEnd < addDaysISO(input.today, 14)) harvestEnd = addDaysISO(input.today, 14);
  return {
    crop_name: input.cropName.trim(),
    item_id: input.itemId,
    category: input.category,
    planting_stock: "seeds",
    growing_location: "in_ground",
    sow_date: input.sowDate,
    transplant_date: null,
    harvest_start: harvestStart,
    harvest_end: harvestEnd,
    termination_date: null,
    days_to_maturity: dtm,
    status: picking ? "harvesting" : "planted",
    location_place: "farm",
    location_quadrant: input.quadrant,
    location_rows: String(input.row),
    bed_feet: input.feet && input.feet > 0 ? input.feet : null,
    tasks_on: false,
  };
}

/** The slice of a `farm_notes` row the walk shows. */
export interface RowNote {
  id: string;
  date: string;
  text: string;
  location_quadrant: number | null;
  location_rows: string | null;
  planting_id: string | null;
  photo_urls: string[];
  /** The task made from the note, when there is one. */
  task_id: string | null;
}

/** The notes that belong to a stop: taken in that row, or about a planting standing in it. Newest first. */
export function notesForStop(notes: RowNote[], stop: WalkStop): RowNote[] {
  const ids = new Set(stop.plantings.map((p) => p.id));
  return notes
    .filter((n) => {
      if (n.planting_id && ids.has(n.planting_id)) return true;
      if (stop.quadrant === null || stop.row === null) return false;
      return n.location_quadrant === stop.quadrant && parseRows(n.location_rows).includes(stop.row);
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
