/**
 * The planter boxes on the Planting Calendar: every box is a lane, as every
 * numbered row is, and each `planter_box_plantings` row is a bar in the same
 * stage colours. Pure; tested in tests/lib/planter-box-calendar.test.ts.
 *
 * `planted_date` is the day a planting goes into the box, `sow_date` the day
 * it is sown in trays (empty = straight into the box), `end_date` the day it
 * is out. The records stay the ones the chefs' list and the box maps read.
 */
import {
  diffDays,
  latestMove,
  plantingCategoryForItem,
  plantingSegments,
  type DateSpan,
  type PlantingRow,
  type StageSegment,
} from "@/lib/planting-calendar";
import type { PlantingLifecycle } from "@/lib/production-value/constants";
import { addDaysISO, comparePlanterBoxes } from "@/lib/utils";

export type BoxPlantingStatus = "planned" | "active" | "removed";

export const BOX_STATUS_LABELS: Record<BoxPlantingStatus, string> = {
  planned: "Planned",
  active: "In the box",
  removed: "Taken out",
};

export interface CalendarBox {
  id: string;
  name: string;
  size: string | null;
  sort_order: number | null;
}

export interface BoxPlanting {
  id: string;
  box_id: string;
  item_id: string | null;
  name: string;
  lifecycle: PlantingLifecycle;
  sow_date: string | null;
  planted_date: string;
  harvest_start: string | null;
  harvest_end: string | null;
  end_date: string | null;
  value_amount: number;
  seasonal_months: number[];
  status: BoxPlantingStatus;
  notes: string | null;
}

/** A database row as the calendar reads it. */
export function toBoxPlanting(p: Record<string, any>): BoxPlanting {
  return {
    id: p.id,
    box_id: p.box_id,
    item_id: p.item_id ?? null,
    name: p.name,
    lifecycle: p.lifecycle,
    sow_date: p.sow_date ?? null,
    planted_date: p.planted_date,
    harvest_start: p.harvest_start ?? null,
    harvest_end: p.harvest_end ?? null,
    end_date: p.end_date ?? null,
    value_amount: Number(p.value_amount) || 0,
    seasonal_months: p.seasonal_months ?? [],
    status: p.status,
    notes: p.notes ?? null,
  };
}

const isPerennial = (p: BoxPlanting) => p.lifecycle !== "annual";

/**
 * The planting in the calendar's own shape, for the search, the filters and
 * the stage colours. A perennial still in its box has no end: its end_date is
 * the end of a season's value, not a day it comes out.
 */
export function boxPlantingRow(p: BoxPlanting, box: Pick<CalendarBox, "name">, today: string, itemCategory?: string | null): PlantingRow {
  const picking = p.harvest_start !== null && p.harvest_start <= today;
  return {
    id: p.id,
    crop_name: p.name,
    variety: null,
    category: itemCategory ? plantingCategoryForItem(itemCategory) : null,
    item_id: p.item_id,
    status: p.status === "planned" ? "planned" : p.status === "removed" ? "terminated" : picking ? "harvesting" : "growing",
    planting_stock: null,
    sow_date: p.sow_date ?? p.planted_date,
    transplant_date: p.sow_date && p.sow_date < p.planted_date ? p.planted_date : null,
    harvest_start: p.harvest_start,
    harvest_end: p.harvest_end,
    termination_date: isPerennial(p) && p.status === "active" ? null : p.end_date,
    days_to_maturity: null,
    quantity: null,
    quantity_unit: null,
    location: box.name,
    location_place: /^U\d/i.test(box.name) ? "understudy" : "press",
    location_quadrant: null,
    location_rows: null,
    notes: p.notes,
  };
}

const monthEnd = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};

/** A perennial is pickable in its months, or all year when it has none, from its first pick when there is one. */
function perennialSegments(p: BoxPlanting, until: string): StageSegment[] {
  const out: StageSegment[] = [];
  if (p.sow_date && p.sow_date < p.planted_date) out.push({ stage: "tray", start: p.sow_date, end: addDaysISO(p.planted_date, -1) });
  for (let start = p.planted_date; start <= until; ) {
    const waiting = p.harvest_start !== null && start < p.harvest_start;
    const turn = waiting ? addDaysISO(p.harvest_start!, -1) : until;
    const last = [monthEnd(start), turn, until].sort()[0]!;
    const stage = !waiting && (p.seasonal_months.length === 0 || p.seasonal_months.includes(Number(start.slice(5, 7)))) ? "harvest" : "growing";
    const before = out[out.length - 1];
    if (before?.stage === stage) before.end = last;
    else out.push({ stage, start, end: last });
    start = addDaysISO(last, 1);
  }
  return out;
}

export interface BoxBar {
  segments: StageSegment[];
  span: DateSpan;
  /** Nothing says when it comes out. */
  openEnd: boolean;
}

/** One planting's bar. `horizon` is the last day drawn, for what has no end. */
export function boxBar(p: BoxPlanting, today: string, horizon: string): BoxBar | null {
  let segments: StageSegment[];
  let openEnd = false;
  if (isPerennial(p) && !p.harvest_end) {
    const end = p.status === "active" ? null : p.end_date;
    openEnd = end === null;
    segments = perennialSegments(p, end ?? horizon);
  } else {
    const row = boxPlantingRow(p, { name: "" }, today);
    segments = plantingSegments(row);
    const last = segments[segments.length - 1];
    // Still in the box after the day it was meant to be out, or a perennial after its last pick.
    const stays = p.status !== "active" ? null : isPerennial(p) ? horizon : today;
    if (last && stays && last.end < stays) {
      openEnd = true;
      segments = [...segments, { stage: "holding", start: addDaysISO(last.end, 1), end: stays }];
    }
    openEnd ||= isPerennial(p) && p.status !== "removed" && !p.end_date;
  }
  if (segments.length === 0) return null;
  return { segments, span: { start: segments[0]!.start, end: segments[segments.length - 1]!.end }, openEnd };
}

/** How many days later a bar may be dragged; null = not at all. A perennial already in its box stays where it is. */
export function latestBoxMove(p: BoxPlanting, today: string): number | null {
  if (isPerennial(p) && p.status !== "planned") return null;
  return latestMove(boxPlantingRow(p, { name: "" }, today), today);
}

/** What the bar's first day is. */
export function boxStartWord(p: BoxPlanting): string {
  const done = p.status !== "planned";
  return p.sow_date ? (done ? "Sown" : "Sow") : done ? "Planted" : "Plant";
}

const DATES = ["sow_date", "planted_date", "harvest_start", "harvest_end", "end_date"] as const;
type BoxDates = Partial<Pick<BoxPlanting, (typeof DATES)[number]>>;

/** Every date of the planting `days` later. */
export function shiftBoxPlanting(p: BoxPlanting, days: number): BoxDates {
  const out: BoxDates = {};
  for (const f of DATES) {
    const date = p[f];
    if (date) out[f] = addDaysISO(date, days);
  }
  return out;
}

/** The change to save when a planned planting really went into its box: what follows moves by the same slip. */
export function markBoxPlanted(p: BoxPlanting, date: string): BoxDates & { status: BoxPlantingStatus } {
  const { sow_date: _sown, ...later } = shiftBoxPlanting(p, diffDays(p.planted_date, date));
  // The tray sowing already happened on its own day.
  const sown = p.sow_date && p.sow_date > date ? { sow_date: date } : {};
  return { ...later, ...sown, status: "active" };
}

/** Why these dates cannot be saved, in words, or null. The database refuses the same ones. */
export function boxDatesProblem(p: BoxDates): string | null {
  if (p.sow_date && p.planted_date && p.sow_date > p.planted_date) return "The tray sowing is after the day it goes into the box.";
  if (p.harvest_start && p.planted_date && p.harvest_start < p.planted_date) return "The first pick is before the day it goes into the box.";
  if (p.harvest_end && !p.harvest_start) return "Add the first pick too, or clear the last pick.";
  if (p.harvest_end && p.harvest_start && p.harvest_end < p.harvest_start) return "The last pick is before the first pick.";
  if (p.end_date && p.planted_date && p.end_date < p.planted_date) return "It comes out before the day it goes into the box.";
  return null;
}

export interface BoxGroup {
  key: string;
  label: string;
  boxes: CalendarBox[];
}

const SERIES: { key: string; label: string; match: RegExp }[] = [
  { key: "st", label: "PRESS tanks", match: /^ST\d/i },
  { key: "g", label: "PRESS grapes", match: /^G\d/i },
  { key: "u", label: "Under-Study", match: /^U\d/i },
];

/** Every box in walking order, by where it stands: the calendar's "quadrants". */
export function boxGroups(boxes: CalendarBox[]): BoxGroup[] {
  const sorted = [...boxes].sort(comparePlanterBoxes);
  const seriesOf = (b: CalendarBox) => SERIES.find((s) => s.match.test(b.name))?.key ?? "other";
  return [...SERIES, { key: "other", label: "Other boxes" }]
    .map(({ key, label }) => ({ key: `box-${key}`, label, boxes: sorted.filter((b) => seriesOf(b) === key) }))
    .filter((g) => g.boxes.length > 0);
}

/** The days a planting takes up its box; days in trays are not in it yet. */
export function inBox(bar: BoxBar, date: string): boolean {
  return bar.segments.some((s) => s.stage !== "tray" && s.start <= date && date <= s.end);
}
