/**
 * Planting calendar — what the views need on top of the dates: week numbers
 * and date labels for the timelines, the frost band, search and filters, and
 * the list view's sort and CSV. Pure; tested in
 * tests/lib/planting-calendar-view.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import {
  dayFraction,
  diffDays,
  hasTrayStage,
  isIsoDate,
  nextAction,
  parseRows,
  plantingLabel,
  plantingSpan,
  plantingWhere,
} from "./compute";
import { QUANTITY_UNIT_LABELS } from "./meta";
import type { DateSpan, PlantingRow, StageKey, StageSegment, TimelineWindow } from "./types";

// ── Week numbers ─────────────────────────────────────────────────────

/** ISO week number (weeks start Monday; week 1 holds the year's first Thursday). */
export function isoWeek(date: string): number {
  // Midnight, not noon: the count below is in whole days from Jan 1.
  const d = new Date(date + "T00:00:00Z");
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
}

export interface WeekTick {
  /** The Monday the week starts on. */
  date: string;
  week: number;
  /** Where that Monday sits in the window, as a fraction of its width. */
  at: number;
}

/**
 * The Mondays in a window. With `every` 2 only odd-numbered weeks are kept
 * (1, 3, 5 …), which is what fits under twelve months on a phone; with 4,
 * every fourth (1, 5, 9 …), for eighteen. A week 53 is then left out: it would
 * sit on top of week 1.
 */
export function weekTicks(win: TimelineWindow, every = 1): WeekTick[] {
  const out: WeekTick[] = [];
  const dow = new Date(win.start + "T12:00:00Z").getUTCDay();
  let d = addDaysISO(win.start, (8 - dow) % 7);
  for (; d <= win.end; d = addDaysISO(d, 7)) {
    const week = isoWeek(d);
    if (every > 1 && week % every !== 1) continue;
    if (every > 2 && week === 53) continue;
    out.push({ date: d, week, at: diffDays(win.start, d) / win.totalDays });
  }
  return out;
}

// ── Dates printed under a bar ────────────────────────────────────────

export interface BarDateLabel {
  date: string;
  /** Fraction of the window's width the label hangs from. */
  at: number;
  /** "start": the label runs right from `at`; "end": it finishes at `at`. */
  align: "start" | "end";
}

/**
 * The dates worth printing under a bar: the day each stage starts (sow,
 * transplant, first harvest) and the planting's last day. A label that would
 * sit on top of the one before it is left out — the earlier date wins.
 * `labelWidth` is one label's width as a fraction of the window. With
 * `openEnd` the last day is left off: the bar ends where it is drawn only
 * because nothing says when the planting finishes (see `hasKnownEnd`).
 */
export function barDateLabels(
  segments: StageSegment[],
  win: TimelineWindow,
  labelWidth = 0.036,
  openEnd = false,
): BarDateLabel[] {
  const out: BarDateLabel[] = [];
  let right = Number.NEGATIVE_INFINITY;
  for (const seg of segments) {
    if (seg.stage === "holding") continue;
    const at = dayFraction(seg.start, win);
    if (at === null || at < right) continue;
    out.push({ date: seg.start, at, align: "start" });
    right = at + labelWidth;
  }
  const last = openEnd ? undefined : segments[segments.length - 1];
  const endAt = last ? dayFraction(last.end, win) : null;
  if (last && endAt !== null) {
    const edge = endAt + 1 / win.totalDays;
    if (edge - labelWidth >= right) out.push({ date: last.end, at: edge, align: "end" });
  }
  return out;
}

/**
 * True when the planting says when it ends — a pull-out date, or a last
 * harvest. Without one its bar stops at a drawing default (45 days of
 * growing, 14 of harvest), which is not a date to print.
 */
export function hasKnownEnd(p: Pick<PlantingRow, "harvest_start" | "harvest_end" | "termination_date">): boolean {
  if (isIsoDate(p.termination_date)) return true;
  return isIsoDate(p.harvest_start) && isIsoDate(p.harvest_end) && p.harvest_end >= p.harvest_start;
}

/** "6 trays", "1 row", "5 row feet" — or null when no amount was entered. */
export function amountLabel(quantity: number | null | undefined, unit: string | null | undefined): string | null {
  if (quantity === null || quantity === undefined) return null;
  const many = QUANTITY_UNIT_LABELS[unit ?? ""] ?? unit ?? "";
  const one: Record<string, string> = {
    rows: "row",
    "row feet": "row foot",
    plants: "plant",
    trays: "tray",
    containers: "container",
    beds: "bed",
  };
  return `${quantity} ${quantity === 1 ? (one[many] ?? many) : many}`.trim();
}

// ── Frost ────────────────────────────────────────────────────────────

/** First and last frost of a winter, each written MM-DD. */
export interface FrostDates {
  first: string;
  last: string;
}

/** Yountville values Micheal had in his Tend settings (2026-12-07). */
export const DEFAULT_FROST: FrostDates = { first: "11-26", last: "03-03" };

/** True for a real month-day written MM-DD (Feb 29 is refused: it is not there every year). */
export function isMonthDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{2}-\d{2}$/.test(value) && isIsoDate(`2023-${value}`);
}

/** Frost dates from `farm_settings` rows, falling back to the defaults for anything missing or malformed. */
export function frostFromSettings(rows: { key: string; value: string | null }[] | null | undefined): FrostDates {
  const get = (key: string) => rows?.find((r) => r.key === key)?.value;
  const first = get("frost_first");
  const last = get("frost_last");
  return {
    first: isMonthDay(first) ? first : DEFAULT_FROST.first,
    last: isMonthDay(last) ? last : DEFAULT_FROST.last,
  };
}

/**
 * Each winter's frost span that touches the window: first frost of one year
 * through last frost of the next. When the "last" date is not earlier in the
 * year than the "first" (a place with frost inside one calendar year) the
 * span stays inside that year.
 */
export function frostSpans(win: TimelineWindow, frost: FrostDates): DateSpan[] {
  const wraps = frost.last < frost.first;
  const out: DateSpan[] = [];
  const firstYear = Number(win.start.slice(0, 4)) - 1;
  const lastYear = Number(win.end.slice(0, 4));
  for (let y = firstYear; y <= lastYear; y++) {
    const span = { start: `${y}-${frost.first}`, end: `${wraps ? y + 1 : y}-${frost.last}` };
    if (span.end >= win.start && span.start <= win.end) out.push(span);
  }
  return out;
}

/** True when `date` falls between a first frost and the last frost that follows it. */
export function inFrost(date: string, frost: FrostDates): boolean {
  const md = date.slice(5);
  return frost.last < frost.first ? md >= frost.first || md <= frost.last : md >= frost.first && md <= frost.last;
}

/** The first frost on or after `date`. */
export function nextFirstFrost(date: string, frost: FrostDates): string {
  const year = Number(date.slice(0, 4));
  const thisYear = `${year}-${frost.first}`;
  return thisYear >= date ? thisYear : `${year + 1}-${frost.first}`;
}

// ── Search and filters ───────────────────────────────────────────────

/** Where a planting stands by what has been recorded, not by what the dates hoped for. */
export type PlantingStanding = "planned" | StageKey | "done";

export function standing(p: Pick<PlantingRow, "status" | "sow_date" | "transplant_date">): PlantingStanding {
  switch (p.status) {
    case "planted":
      return hasTrayStage(p) ? "tray" : "growing";
    case "growing":
      return "growing";
    case "harvesting":
      return "harvest";
    case "terminated":
    case "cancelled":
      return "done";
    default:
      return "planned";
  }
}

export type StageFilter = "all" | "late" | "planned" | "tray" | "growing" | "harvest";

export const STAGE_FILTERS: { key: StageFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "late", label: "Late" },
  { key: "planned", label: "Not sown" },
  { key: "tray", label: "In trays" },
  { key: "growing", label: "Growing" },
  { key: "harvest", label: "Harvest" },
];

export interface PlantingFilter {
  query: string;
  /** A `placeKey`, or "all". */
  place: string;
  /** A `plantings.category`, or "all". */
  category: string;
  stage: StageFilter;
  /** Only plantings with a day in this calendar year; null = every year. */
  year: number | null;
}

export const NO_FILTER: PlantingFilter = { query: "", place: "all", category: "all", stage: "all", year: null };

/** How many of the filter's parts are narrowing the list. */
export function activeFilterCount(f: PlantingFilter): number {
  return (
    (f.query.trim() ? 1 : 0) +
    (f.place !== "all" ? 1 : 0) +
    (f.category !== "all" ? 1 : 0) +
    (f.stage !== "all" ? 1 : 0) +
    (f.year !== null ? 1 : 0)
  );
}

/** The part of the farm a planting is in: "q3", "greenhouse", "press", "understudy", "other" or "none". */
export function placeKey(p: Pick<PlantingRow, "location" | "location_place" | "location_quadrant">): string {
  if (p.location_quadrant) return `q${p.location_quadrant}`;
  if (p.location_place === "greenhouse" || p.location_place === "press" || p.location_place === "understudy") {
    return p.location_place;
  }
  if (p.location?.trim() || p.location_place === "farm") return "other";
  return "none";
}

const PLACE_ORDER = ["greenhouse", "press", "understudy", "other", "none"];

export function placeLabel(key: string): string {
  const q = /^q(\d+)$/.exec(key);
  if (q) return `Quadrant ${q[1]}`;
  if (key === "greenhouse") return "Greenhouse";
  if (key === "press") return "Press";
  if (key === "understudy") return "Under-Study";
  if (key === "other") return "Other ground";
  return "No location yet";
}

/** The places the plantings are actually in, quadrants first. */
export function placeOptions(plantings: PlantingRow[]): { key: string; label: string }[] {
  const keys = Array.from(new Set(plantings.map(placeKey)));
  const rank = (k: string) => {
    const q = /^q(\d+)$/.exec(k);
    return q ? Number(q[1]) : 100 + PLACE_ORDER.indexOf(k);
  };
  return keys.sort((a, b) => rank(a) - rank(b)).map((key) => ({ key, label: placeLabel(key) }));
}

export const CATEGORY_LABELS: Record<string, string> = {
  flowers: "Flowers",
  herbs: "Herbs & leaves",
  fruit: "Fruit & veg",
  micro: "Microgreens",
  leaf: "Leaf",
  brassicas: "Brassicas",
  roots: "Roots",
  wilds: "Wilds",
  other: "Other",
};

/** The calendar years the plantings touch, plus this year and next, oldest first. */
export function yearOptions(plantings: PlantingRow[], today: string): number[] {
  const thisYear = Number(today.slice(0, 4));
  const years = new Set<number>([thisYear, thisYear + 1]);
  for (const p of plantings) {
    const span = plantingSpan(p);
    if (!span) continue;
    for (let y = Number(span.start.slice(0, 4)); y <= Number(span.end.slice(0, 4)); y++) years.add(y);
  }
  return Array.from(years).sort((a, b) => a - b);
}

/** True when a planting passes every part of the filter. */
export function matchesFilter(p: PlantingRow, f: PlantingFilter, today: string): boolean {
  if (f.place !== "all" && placeKey(p) !== f.place) return false;
  if (f.category !== "all" && (p.category ?? "other") !== f.category) return false;
  if (f.stage === "late") {
    if (!nextAction(p, today)?.overdue) return false;
  } else if (f.stage !== "all" && standing(p) !== f.stage) {
    return false;
  }
  if (f.year !== null) {
    const span = plantingSpan(p);
    if (!span || span.end < `${f.year}-01-01` || span.start > `${f.year}-12-31`) return false;
  }
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const hay = [p.crop_name, p.variety, plantingWhere(p), p.notes].filter(Boolean).join(" ").toLowerCase();
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

// ── List view ────────────────────────────────────────────────────────

export type PlantingSort = "sow" | "harvest" | "crop" | "place";

export const SORT_LABELS: Record<PlantingSort, string> = {
  sow: "Sow date",
  harvest: "First harvest",
  crop: "Crop",
  place: "Place",
};

function placeRank(p: PlantingRow): number {
  const key = placeKey(p);
  const q = /^q(\d+)$/.exec(key);
  const rows = parseRows(p.location_rows);
  return q ? Number(q[1]) * 1000 + (rows[0] ?? 999) : 100_000 + PLACE_ORDER.indexOf(key);
}

/** A sorted copy. Plantings missing the sort's date go last; ties fall back to the crop name. */
export function sortPlantings(plantings: PlantingRow[], sort: PlantingSort): PlantingRow[] {
  const byName = (a: PlantingRow, b: PlantingRow) => plantingLabel(a).localeCompare(plantingLabel(b));
  const byDate = (pick: (p: PlantingRow) => string | null) => (a: PlantingRow, b: PlantingRow) => {
    const da = pick(a);
    const db = pick(b);
    if (da && db) return da.localeCompare(db) || byName(a, b);
    if (da) return -1;
    if (db) return 1;
    return byName(a, b);
  };
  const copy = [...plantings];
  if (sort === "crop") return copy.sort((a, b) => byName(a, b) || (a.sow_date ?? "").localeCompare(b.sow_date ?? ""));
  if (sort === "place") return copy.sort((a, b) => placeRank(a) - placeRank(b) || byName(a, b));
  if (sort === "harvest") return copy.sort(byDate((p) => (isIsoDate(p.harvest_start) ? p.harvest_start : null)));
  return copy.sort(byDate((p) => plantingSpan(p)?.start ?? null));
}

/**
 * One CSV cell. Quoted when it holds a comma, quote or line break. Text that
 * a spreadsheet would run as a formula (leading = + - @) gets a leading
 * apostrophe, unless it is a plain number.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS: { head: string; cell: (p: PlantingRow) => string | number | null }[] = [
  { head: "Crop", cell: (p) => p.crop_name },
  { head: "Variety", cell: (p) => p.variety },
  { head: "Type", cell: (p) => CATEGORY_LABELS[p.category ?? "other"] ?? p.category },
  { head: "Status", cell: (p) => p.status },
  { head: "Where", cell: (p) => plantingWhere(p) },
  { head: "Quadrant", cell: (p) => p.location_quadrant },
  { head: "Rows", cell: (p) => p.location_rows },
  { head: "Sow", cell: (p) => p.sow_date },
  { head: "Transplant", cell: (p) => p.transplant_date },
  { head: "First harvest", cell: (p) => p.harvest_start },
  { head: "Last harvest", cell: (p) => p.harvest_end },
  { head: "Pull out", cell: (p) => p.termination_date },
  { head: "Days to first harvest", cell: (p) => p.days_to_maturity },
  { head: "Amount", cell: (p) => p.quantity },
  { head: "Unit", cell: (p) => (p.quantity === null ? null : p.quantity_unit) },
  { head: "Notes", cell: (p) => p.notes },
  { head: "Feet per row", cell: (p) => p.bed_feet ?? null },
];

/** The plantings as CSV text, in the order given, with a header row. */
export function plantingsCsv(plantings: PlantingRow[]): string {
  const lines = [CSV_COLUMNS.map((c) => csvCell(c.head)).join(",")];
  for (const p of plantings) lines.push(CSV_COLUMNS.map((c) => csvCell(c.cell(p))).join(","));
  return lines.join("\r\n") + "\r\n";
}
