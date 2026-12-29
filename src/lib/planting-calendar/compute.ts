/**
 * Planting calendar — pure compute. No I/O; unit-tested in
 * tests/lib/planting-calendar.test.ts.
 *
 * A planting is read as up to four stages on one line:
 *   tray (sow → transplant) · growing (in the ground → first harvest) ·
 *   harvest (first → last harvest) · holding (last harvest → pulled out).
 * Every view (month grid, row map, crop succession, "coming up") is built
 * from the same five dates, so they can never disagree.
 */

import { addDaysISO } from "@/lib/utils";
import { CORN_FIELD, cornFieldRows, formatLocation, type TaskPlace, TASK_PLACES } from "@/lib/tasks/location";
import type {
  DateSpan,
  Lane,
  LaneGroup,
  MilestoneKind,
  PlantingAction,
  PlantingEvent,
  PlantingRow,
  PlantingStatus,
  RowOverlap,
  StageSegment,
  SupplyGap,
  TimelineMonth,
  TimelineWindow,
} from "./types";

/** Rows per field quadrant at Tallent Lane. A row used beyond the count still gets a lane. */
export const FIELD_LAYOUT: Record<number, number> = { 1: 12, 2: 12, 3: 13, 4: 18 };

/** Shown when a planting has a first harvest but no last harvest or pull date. */
export const DEFAULT_HARVEST_DAYS = 14;
/** Shown when a planting has neither a first harvest nor days to maturity. */
export const DEFAULT_GROW_DAYS = 45;

export const STATUS_RANK: Record<string, number> = {
  planned: 0,
  planted: 1,
  growing: 2,
  harvesting: 3,
  terminated: 4,
};

/** Status a planting reaches when a milestone is done. */
export const MILESTONE_STATUS: Record<MilestoneKind, PlantingStatus> = {
  sow: "planted",
  transplant: "growing",
  harvest_start: "harvesting",
  pull: "terminated",
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ── Dates ────────────────────────────────────────────────────────────

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Whole days from one ISO date to another (negative when `to` is earlier). */
export function diffDays(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / 86_400_000);
}

function iso(value: string | null | undefined): string | null {
  return isIsoDate(value) ? value : null;
}

function overlap(a: DateSpan, b: DateSpan): DateSpan | null {
  const start = a.start > b.start ? a.start : b.start;
  const end = a.end < b.end ? a.end : b.end;
  return start <= end ? { start, end } : null;
}

// ── One planting ─────────────────────────────────────────────────────

/** True when the planting starts in a tray and moves to the ground later. */
export function hasTrayStage(p: Pick<PlantingRow, "sow_date" | "transplant_date">): boolean {
  const sow = iso(p.sow_date);
  const tp = iso(p.transplant_date);
  return !!(sow && tp && sow < tp);
}

/** The stages of a planting in date order. Empty when it has no dates. */
export function plantingSegments(p: PlantingRow): StageSegment[] {
  const sow = iso(p.sow_date);
  const tp = iso(p.transplant_date);
  const hs = iso(p.harvest_start);
  const he = iso(p.harvest_end);
  const term = iso(p.termination_date);
  const tray = hasTrayStage(p);
  const fieldStart = tray ? tp : (sow ?? tp);
  const segs: StageSegment[] = [];

  if (tray && sow && tp) segs.push({ stage: "tray", start: sow, end: addDaysISO(tp, -1) });

  if (fieldStart) {
    const growEnd = hs
      ? addDaysISO(hs, -1)
      : (term ?? addDaysISO(fieldStart, p.days_to_maturity && p.days_to_maturity > 0 ? p.days_to_maturity : DEFAULT_GROW_DAYS));
    if (growEnd >= fieldStart) segs.push({ stage: "growing", start: fieldStart, end: growEnd });
  }

  if (hs) {
    const harvestEnd = he && he >= hs ? he : term && term >= hs ? term : addDaysISO(hs, DEFAULT_HARVEST_DAYS);
    segs.push({ stage: "harvest", start: hs, end: harvestEnd });
    if (term && term > harvestEnd) segs.push({ stage: "holding", start: addDaysISO(harvestEnd, 1), end: term });
  }

  // Pulled out before the plan ran its course: nothing exists past that day.
  if (!term) return segs;
  return segs
    .filter((s) => s.start <= term)
    .map((s) => (s.end > term ? { ...s, end: term } : s));
}

/** First day to last day of a planting, trays included. */
export function plantingSpan(p: PlantingRow): DateSpan | null {
  const segs = plantingSegments(p);
  if (segs.length === 0) return null;
  return { start: segs[0]!.start, end: segs[segs.length - 1]!.end };
}

/** The days a planting holds ground — the tray stage is not in the row yet. */
export function fieldSpan(p: PlantingRow): DateSpan | null {
  const segs = plantingSegments(p).filter((s) => s.stage !== "tray");
  if (segs.length === 0) return null;
  return { start: segs[0]!.start, end: segs[segs.length - 1]!.end };
}

/** The dated milestones of a planting. A cancelled planting has none. */
export function plantingEvents(p: PlantingRow): PlantingEvent[] {
  if (p.status === "cancelled") return [];
  const rank = STATUS_RANK[p.status ?? "planned"] ?? 0;
  const out: PlantingEvent[] = [];
  const sow = iso(p.sow_date);
  const tp = iso(p.transplant_date);
  const hs = iso(p.harvest_start);
  const pull = iso(p.termination_date) ?? iso(p.harvest_end);
  if (sow) out.push({ plantingId: p.id, kind: "sow", date: sow, done: rank >= 1 });
  if (tp) out.push({ plantingId: p.id, kind: "transplant", date: tp, done: rank >= 2 });
  if (hs) out.push({ plantingId: p.id, kind: "harvest_start", date: hs, done: rank >= 3 });
  if (pull) out.push({ plantingId: p.id, kind: "pull", date: pull, done: rank >= 4 });
  return out;
}

/** The next milestone that has not happened yet, or null when there is none. */
export function nextAction(p: PlantingRow, today: string): PlantingAction | null {
  const next = plantingEvents(p).find((e) => !e.done);
  if (!next) return null;
  const inDays = diffDays(today, next.date);
  return { ...next, overdue: inDays < 0, inDays };
}

/** Every planting's next milestone that is overdue or due within `horizonDays`. */
export function comingUp(plantings: PlantingRow[], today: string, horizonDays = 14): PlantingAction[] {
  const names = new Map(plantings.map((p) => [p.id, p.crop_name]));
  return plantings
    .map((p) => nextAction(p, today))
    .filter((a): a is PlantingAction => a !== null && a.inDays <= horizonDays)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || (names.get(a.plantingId) ?? "").localeCompare(names.get(b.plantingId) ?? ""),
    );
}

/**
 * The change to save when a milestone really happened on `date`. Later dates
 * move by the same number of days (sown five days late = harvest five days
 * late). Status only ever moves forward.
 */
export function applyMilestone(p: PlantingRow, kind: MilestoneKind, date: string): Partial<PlantingRow> {
  const shift = (d: string | null, by: number) => (iso(d) ? addDaysISO(d as string, by) : d);
  const current = STATUS_RANK[p.status ?? "planned"] ?? 0;
  const reached = MILESTONE_STATUS[kind];
  const status = (STATUS_RANK[reached] ?? 0) > current ? reached : ((p.status ?? "planned") as PlantingStatus);

  if (kind === "sow") {
    const by = iso(p.sow_date) ? diffDays(p.sow_date as string, date) : 0;
    return {
      sow_date: date,
      transplant_date: shift(p.transplant_date, by),
      harvest_start: shift(p.harvest_start, by),
      harvest_end: shift(p.harvest_end, by),
      termination_date: shift(p.termination_date, by),
      status,
    };
  }
  if (kind === "transplant") {
    const by = iso(p.transplant_date) ? diffDays(p.transplant_date as string, date) : 0;
    return {
      transplant_date: date,
      harvest_start: shift(p.harvest_start, by),
      harvest_end: shift(p.harvest_end, by),
      termination_date: shift(p.termination_date, by),
      status,
    };
  }
  if (kind === "harvest_start") {
    const by = iso(p.harvest_start) ? diffDays(p.harvest_start as string, date) : 0;
    return {
      harvest_start: date,
      harvest_end: shift(p.harvest_end, by),
      termination_date: shift(p.termination_date, by),
      status,
    };
  }
  const he = iso(p.harvest_end);
  return { termination_date: date, harvest_end: he && he > date ? date : p.harvest_end, status };
}

/**
 * The change to save when a whole planting moves `days` later (negative =
 * earlier): every date it has moves together, nothing else changes.
 */
export function shiftPlanting(p: PlantingRow, days: number): Partial<PlantingRow> {
  const by = Math.trunc(days);
  const out: Partial<PlantingRow> = {};
  for (const f of DATE_FIELDS) {
    const v = iso(p[f]);
    if (v) out[f] = addDaysISO(v, by);
  }
  return out;
}

/** "Sugar Snap Peas · Purple". */
export function plantingLabel(p: Pick<PlantingRow, "crop_name" | "variety">): string {
  return p.variety ? `${p.crop_name} · ${p.variety}` : p.crop_name;
}

function placeOf(p: Pick<PlantingRow, "location_place">): TaskPlace | null {
  return TASK_PLACES.includes(p.location_place as TaskPlace) ? (p.location_place as TaskPlace) : null;
}

/** "Farm · Quadrant 3 · Rows 5-6", "Garlic field · Rows 1-14", or null. */
export function plantingWhere(
  p: Pick<PlantingRow, "location" | "location_place" | "location_quadrant" | "location_rows">,
  lang: "en" | "es" = "en",
): string | null {
  const place = placeOf(p);
  const area = p.location?.trim() || null;
  // A named spot stands in for the generic "Farm".
  const base = formatLocation(
    {
      location_place: area && (place === "farm" || place === null) ? null : place,
      location_quadrant: p.location_quadrant,
      location_rows: p.location_rows,
    },
    lang,
  );
  return [area, base].filter(Boolean).join(" · ") || null;
}

/** "Q3 R5-6" — the tight form for bar labels. A named spot keeps its name: "Q3 Corn Field". */
export function plantingWhereShort(
  p: Pick<PlantingRow, "location" | "location_place" | "location_quadrant" | "location_rows">,
): string | null {
  const rows = p.location_rows?.trim();
  if (p.location_quadrant) {
    if (!rows) return `Q${p.location_quadrant}`;
    const corn = cornFieldRows(rows);
    if (corn) return `Q${p.location_quadrant} ${CORN_FIELD.name} R${corn.replace(/\s+/g, "")}`;
    return /\d/.test(rows) ? `Q${p.location_quadrant} R${rows.replace(/\s+/g, "")}` : `Q${p.location_quadrant} ${rows}`;
  }
  if (p.location?.trim()) return p.location.trim();
  const place = placeOf(p);
  if (place === "greenhouse") return "Greenhouse";
  if (place === "press") return "Press";
  if (place === "understudy") return "Under-Study";
  return null;
}

// ── Rows ─────────────────────────────────────────────────────────────

/** "4-5, 7" → [4, 5, 7]. Text with no row numbers ("Corn Field") → []. */
export function parseRows(text: string | null | undefined): number[] {
  if (!text) return [];
  const found = new Set<number>();
  const cleaned = text.replace(/[–—]/g, "-");
  if (/[a-z]/i.test(cleaned.replace(/rows?/gi, ""))) return [];
  for (const part of cleaned.replace(/rows?/gi, "").split(/[,;&+]/)) {
    const range = /^\s*(\d{1,3})\s*-\s*(\d{1,3})\s*$/.exec(part);
    const single = /^\s*(\d{1,3})\s*$/.exec(part);
    if (range) {
      const lo = Math.min(Number(range[1]), Number(range[2]));
      const hi = Math.max(Number(range[1]), Number(range[2]));
      for (let n = lo; n <= hi && n - lo < 60; n++) if (n >= 1) found.add(n);
    } else if (single && Number(single[1]) >= 1) {
      found.add(Number(single[1]));
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

/** Only a complete, in-range label identifies the independent Corn Field.
 * Never let a partly parsed number list make the regular rows look free. */
export function numberedCornRows(quadrant: number | null | undefined, label: string | null | undefined) {
  const rows = quadrant === CORN_FIELD.quadrant ? cornFieldRows(label) : null;
  if (!rows || !/^\d{1,2}(?:\s*[-–—]\s*\d{1,2})?(?:\s*,\s*\d{1,2}(?:\s*[-–—]\s*\d{1,2})?)*$/.test(rows)) return [];
  if (rows.match(/\d+/g)?.some(n => Number(n) < 1 || Number(n) > CORN_FIELD.rows)) return [];
  return parseRows(rows);
}

const CORN_ROW_KEY = `q${CORN_FIELD.quadrant}:x:${CORN_FIELD.name.toLowerCase()}:r`;

/** "q3:x:corn field:r4" → 4; any other lane → null. */
export function cornFieldRowOf(laneKey: string): number | null {
  return laneKey.startsWith(CORN_ROW_KEY) ? Number(laneKey.slice(CORN_ROW_KEY.length)) : null;
}

/** The lanes of the row map a planting sits in. */
export function laneKeysFor(p: PlantingRow): string[] {
  const place = placeOf(p);
  const rows = parseRows(p.location_rows);
  const area = p.location?.trim().toLowerCase() ?? "";
  if (p.location_quadrant) {
    if (rows.length > 0) return rows.map((r) => `q${p.location_quadrant}:r${r}`);
    const corn = numberedCornRows(p.location_quadrant, p.location_rows);
    if (corn.length > 0) return corn.map((r) => `${CORN_ROW_KEY}${r}`);
    return [`q${p.location_quadrant}:x:${(p.location_rows?.trim() || p.location?.trim() || "").toLowerCase()}`];
  }
  if (place === "greenhouse") return ["greenhouse"];
  if (place === "press" || place === "understudy") return [`planters:${place}`];
  if (area) return [`area:${area}`];
  if (place === "farm") return ["area:"];
  return ["none"];
}

function laneLabelFor(key: string, p: PlantingRow): string {
  if (key === "greenhouse") return "Greenhouse";
  if (key === "planters:press") return "Press";
  if (key === "planters:understudy") return "Under-Study";
  if (key === "none") return "No location yet";
  if (key === "area:") return "Farm, no row yet";
  if (key.startsWith("area:")) return p.location?.trim() || "Farm";
  const corn = cornFieldRowOf(key);
  if (corn) return `${CORN_FIELD.name} · Row ${corn}`;
  return p.location_rows?.trim() || p.location?.trim() || "Whole quadrant";
}

/**
 * The row map: every quadrant with all of its rows (empty rows included, so
 * free ground shows), then ground outside the rows, the greenhouse, the
 * restaurant planters, and anything with no location. Cancelled plantings
 * are left out.
 */
export function buildLaneGroups(plantings: PlantingRow[], layout: Record<number, number> = FIELD_LAYOUT): LaneGroup[] {
  const live = plantings.filter((p) => p.status !== "cancelled");
  const byLane = new Map<string, { label: string; ids: string[] }>();
  for (const p of live) {
    for (const key of laneKeysFor(p)) {
      const lane = byLane.get(key) ?? { label: laneLabelFor(key, p), ids: [] };
      lane.ids.push(p.id);
      byLane.set(key, lane);
    }
  }

  // Once the Corn Field is planned by row, all of its rows show, empty ones too.
  if (Array.from(byLane.keys()).some((key) => cornFieldRowOf(key))) {
    for (let r = 1; r <= CORN_FIELD.rows; r++) {
      const key = `${CORN_ROW_KEY}${r}`;
      if (!byLane.has(key)) byLane.set(key, { label: `${CORN_FIELD.name} · Row ${r}`, ids: [] });
    }
  }

  const quadrants = new Set<number>(Object.keys(layout).map(Number));
  for (const p of live) if (p.location_quadrant) quadrants.add(p.location_quadrant);

  const groups: LaneGroup[] = [];
  for (const q of Array.from(quadrants).sort((a, b) => a - b)) {
    let rowCount = layout[q] ?? 0;
    for (const key of Array.from(byLane.keys())) {
      const m = new RegExp(`^q${q}:r(\\d+)$`).exec(key);
      if (m) rowCount = Math.max(rowCount, Number(m[1]));
    }
    const lanes: Lane[] = [];
    for (let r = 1; r <= rowCount; r++) {
      const key = `q${q}:r${r}`;
      lanes.push({ key, label: `Row ${r}`, plantingIds: byLane.get(key)?.ids ?? [], isRow: true });
    }
    const extras = Array.from(byLane.entries())
      .filter(([key]) => key.startsWith(`q${q}:x:`))
      .map(([key, lane]) => ({ key, label: lane.label, plantingIds: lane.ids, isRow: false }))
      .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
    groups.push({ key: `q${q}`, label: `Quadrant ${q}`, lanes: [...lanes, ...extras] });
  }

  const loose = (prefix: string): Lane[] =>
    Array.from(byLane.entries())
      .filter(([key]) => key === prefix || key.startsWith(`${prefix}:`))
      .map(([key, lane]) => ({ key, label: lane.label, plantingIds: lane.ids, isRow: false }))
      .sort((a, b) => a.label.localeCompare(b.label));

  const other = loose("area");
  if (other.length > 0) groups.push({ key: "other", label: "Other ground", lanes: other });
  const greenhouse = loose("greenhouse");
  if (greenhouse.length > 0) groups.push({ key: "greenhouse", label: "Greenhouse", lanes: greenhouse });
  const planters = loose("planters");
  if (planters.length > 0) groups.push({ key: "planters", label: "Planters", lanes: planters });
  const none = loose("none");
  if (none.length > 0) groups.push({ key: "none", label: "Unplaced", lanes: none });
  return groups;
}

/**
 * Different crops holding the same numbered row on the same days. Sowings of
 * the SAME crop sharing a row are how successions work, so they are not
 * reported.
 */
export function findRowOverlaps(plantings: PlantingRow[], groups: LaneGroup[]): RowOverlap[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: RowOverlap[] = [];
  for (const group of groups) {
    for (const lane of group.lanes) {
      if (!lane.isRow || lane.plantingIds.length < 2) continue;
      for (let i = 0; i < lane.plantingIds.length; i++) {
        for (let j = i + 1; j < lane.plantingIds.length; j++) {
          const a = byId.get(lane.plantingIds[i]!);
          const b = byId.get(lane.plantingIds[j]!);
          if (!a || !b) continue;
          if (a.crop_name.trim().toLowerCase() === b.crop_name.trim().toLowerCase()) continue;
          const sa = fieldSpan(a);
          const sb = fieldSpan(b);
          const shared = sa && sb ? overlap(sa, sb) : null;
          if (shared) {
            out.push({ laneKey: lane.key, laneLabel: `${group.label} · ${lane.label}`, a: a.id, b: b.id, span: shared });
          }
        }
      }
    }
  }
  return out;
}

/** Numbered rows with nothing in the ground on `date`, per quadrant group. */
export function freeRowsOn(plantings: PlantingRow[], groups: LaneGroup[], date: string): Record<string, number> {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: Record<string, number> = {};
  for (const group of groups) {
    const rows = group.lanes.filter((l) => l.isRow);
    if (rows.length === 0) continue;
    out[group.key] = rows.filter(
      (lane) =>
        !lane.plantingIds.some((id) => {
          const p = byId.get(id);
          const span = p ? fieldSpan(p) : null;
          return !!span && span.start <= date && date <= span.end;
        }),
    ).length;
  }
  return out;
}

/** Stack spans that share days into as few tracks as possible. */
export function packTracks(spans: (DateSpan & { id: string })[]): { tracks: Record<string, number>; count: number } {
  const sorted = [...spans].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const lastEnd: string[] = [];
  const tracks: Record<string, number> = {};
  for (const s of sorted) {
    let t = lastEnd.findIndex((end) => end < s.start);
    if (t === -1) t = lastEnd.length;
    lastEnd[t] = s.end;
    tracks[s.id] = t;
  }
  return { tracks, count: Math.max(1, lastEnd.length) };
}

// ── Supply ───────────────────────────────────────────────────────────

/** A planting's harvest window, or null when it has no first harvest. */
export function harvestWindow(p: PlantingRow): DateSpan | null {
  if (p.status === "cancelled") return null;
  const seg = plantingSegments(p).find((s) => s.stage === "harvest");
  return seg ? { start: seg.start, end: seg.end } : null;
}

/**
 * Days with no harvest between the first and last harvest of one crop's
 * sowings — where the kitchen would need the named substitute.
 */
export function supplyGaps(plantings: PlantingRow[]): SupplyGap[] {
  const windows = plantings
    .map(harvestWindow)
    .filter((w): w is DateSpan => w !== null)
    .sort((a, b) => a.start.localeCompare(b.start));
  const gaps: SupplyGap[] = [];
  let coveredTo: string | null = null;
  for (const w of windows) {
    if (coveredTo && diffDays(coveredTo, w.start) > 1) {
      const start = addDaysISO(coveredTo, 1);
      const end = addDaysISO(w.start, -1);
      gaps.push({ start, end, days: diffDays(start, end) + 1 });
    }
    if (!coveredTo || w.end > coveredTo) coveredTo = w.end;
  }
  return gaps;
}

// ── Planning helpers ─────────────────────────────────────────────────

export interface DeriveDatesInput {
  sowDate: string;
  /** Started in a tray and moved to the ground later. */
  transplant: boolean;
  /** Days in the tray before it goes to the ground. */
  trayDays: number;
  /** Days from the field date (transplant, or sowing when direct-seeded) to first harvest. */
  daysToMaturity: number;
  /** Days the harvest lasts. */
  harvestDays: number;
}

export interface DerivedDates {
  sow_date: string;
  transplant_date: string | null;
  harvest_start: string;
  harvest_end: string;
}

/** Work the planting's dates forward from the sow date. */
export function deriveDates(input: DeriveDatesInput): DerivedDates {
  const transplantDate = input.transplant ? addDaysISO(input.sowDate, Math.max(1, input.trayDays)) : null;
  const fieldDate = transplantDate ?? input.sowDate;
  const harvestStart = addDaysISO(fieldDate, Math.max(1, input.daysToMaturity));
  return {
    sow_date: input.sowDate,
    transplant_date: transplantDate,
    harvest_start: harvestStart,
    harvest_end: addDaysISO(harvestStart, Math.max(0, input.harvestDays)),
  };
}

/**
 * The date a plan is built around. "sow" works forward (the day it goes in);
 * "transplant" and "harvest" hold that date and work the earlier ones back —
 * "the kitchen needs it on the 15th, so when do I sow?".
 */
export type PlanAnchor = "sow" | "transplant" | "harvest";

export interface PlanFromAnchorInput extends Omit<DeriveDatesInput, "sowDate"> {
  anchor: PlanAnchor;
  /** The date that holds: the sow, transplant or first-harvest date. */
  date: string;
}

/**
 * Work every date out from the one that is fixed. A transplant anchor on a
 * direct-seeded planting has no transplant date to hold, so it reads as the
 * sow date.
 */
export function planFromAnchor(input: PlanFromAnchorInput): DerivedDates {
  const tray = Math.max(1, input.trayDays);
  const dtm = Math.max(1, input.daysToMaturity);
  let sowDate = input.date;
  if (input.anchor === "harvest") {
    const fieldDate = addDaysISO(input.date, -dtm);
    sowDate = input.transplant ? addDaysISO(fieldDate, -tray) : fieldDate;
  } else if (input.anchor === "transplant" && input.transplant) {
    sowDate = addDaysISO(input.date, -tray);
  }
  return deriveDates({
    sowDate,
    transplant: input.transplant,
    trayDays: input.trayDays,
    daysToMaturity: input.daysToMaturity,
    harvestDays: input.harvestDays,
  });
}

export interface PlanDraft {
  sow_date: string;
  transplant: boolean;
  trayDays: number;
  daysToMaturity: number;
  harvestDays: number;
  transplant_date: string | null;
  harvest_start: string | null;
  harvest_end: string | null;
  /** Which date holds when a number changes. Absent = "sow". */
  anchor?: PlanAnchor;
}

export type PlanField = keyof PlanDraft;

/**
 * `replan` for a plan held on its transplant or first-harvest date. Changing
 * a number, the method or the held date itself re-works the earlier dates
 * back from it; moving an earlier date by hand changes the number behind it
 * and leaves the held date where it is.
 */
function replanBack(draft: PlanDraft, changed: PlanField, anchor: "transplant" | "harvest"): PlanDraft {
  const next = { ...draft };
  const held = anchor === "harvest" ? next.harvest_start : next.transplant_date;
  if (!isIsoDate(held)) return next;

  if (changed === "harvest_end") {
    if (isIsoDate(next.harvest_start) && isIsoDate(next.harvest_end)) {
      next.harvestDays = Math.max(0, diffDays(next.harvest_start, next.harvest_end));
    }
    return next;
  }
  if (changed === "harvest_start" && anchor === "transplant") {
    if (!isIsoDate(next.harvest_start)) return next;
    next.daysToMaturity = Math.max(1, diffDays(held, next.harvest_start));
    next.harvest_end = addDaysISO(next.harvest_start, Math.max(0, next.harvestDays));
    return next;
  }
  if (changed === "sow_date" && isIsoDate(next.sow_date)) {
    if (next.transplant && isIsoDate(next.transplant_date)) {
      next.trayDays = Math.max(1, diffDays(next.sow_date, next.transplant_date));
    } else if (isIsoDate(next.harvest_start)) {
      next.daysToMaturity = Math.max(1, diffDays(next.sow_date, next.harvest_start));
    }
  }
  if (changed === "transplant_date" && anchor === "harvest" && next.transplant && isIsoDate(next.transplant_date)) {
    next.daysToMaturity = Math.max(1, diffDays(next.transplant_date, held));
  }

  const d = planFromAnchor({
    anchor,
    date: held,
    transplant: next.transplant,
    trayDays: next.trayDays,
    daysToMaturity: next.daysToMaturity,
    harvestDays: next.harvestDays,
  });
  next.sow_date = d.sow_date;
  next.transplant_date = d.transplant_date;
  next.harvest_start = d.harvest_start;
  next.harvest_end = d.harvest_end;
  return next;
}

/**
 * Keep a planting form consistent after one field changes. Editing a number
 * (or the sow date / method) pushes the later dates forward; editing a date
 * by hand updates the number behind it and pushes only what comes after.
 * Without a sow date nothing is worked out. A draft anchored on its
 * transplant or first-harvest date works backward instead (`replanBack`).
 */
export function replan(draft: PlanDraft, changed: PlanField): PlanDraft {
  const anchor = draft.anchor ?? "sow";
  if (anchor === "harvest" || (anchor === "transplant" && draft.transplant)) {
    return replanBack(draft, changed, anchor);
  }
  if (!isIsoDate(draft.sow_date)) return draft;
  const next = { ...draft };
  const forward = () => {
    const d = deriveDates({
      sowDate: next.sow_date,
      transplant: next.transplant,
      trayDays: next.trayDays,
      daysToMaturity: next.daysToMaturity,
      harvestDays: next.harvestDays,
    });
    next.transplant_date = d.transplant_date;
    next.harvest_start = d.harvest_start;
    next.harvest_end = d.harvest_end;
  };

  if (changed === "transplant_date") {
    if (!next.transplant || !isIsoDate(next.transplant_date)) return next;
    next.trayDays = Math.max(1, diffDays(next.sow_date, next.transplant_date));
    forward();
    return next;
  }
  if (changed === "harvest_start") {
    if (!isIsoDate(next.harvest_start)) return next;
    const fieldDate = next.transplant && isIsoDate(next.transplant_date) ? next.transplant_date : next.sow_date;
    next.daysToMaturity = Math.max(1, diffDays(fieldDate, next.harvest_start));
    next.harvest_end = addDaysISO(next.harvest_start, Math.max(0, next.harvestDays));
    return next;
  }
  if (changed === "harvest_end") {
    if (isIsoDate(next.harvest_start) && isIsoDate(next.harvest_end)) {
      next.harvestDays = Math.max(0, diffDays(next.harvest_start, next.harvest_end));
    }
    return next;
  }
  forward();
  return next;
}

const DATE_FIELDS = ["sow_date", "transplant_date", "harvest_start", "harvest_end", "termination_date"] as const;

/**
 * Repeat one planting `count` times, `everyDays` apart (count includes the
 * first). Every date moves together.
 */
export function expandSuccession<T extends Partial<Record<(typeof DATE_FIELDS)[number], string | null>>>(
  base: T,
  everyDays: number,
  count: number,
): T[] {
  const total = Math.min(26, Math.max(1, Math.floor(count)));
  const step = Math.max(1, Math.floor(everyDays));
  return Array.from({ length: total }, (_, i) => {
    const copy: T = { ...base };
    for (const f of DATE_FIELDS) {
      const v = base[f];
      if (isIsoDate(v)) (copy as Record<string, unknown>)[f] = addDaysISO(v, i * step);
    }
    return copy;
  });
}

const PLANTING_TASK_TYPES = ["sow", "transplant", "terminate"];
const PLANTING_WORDS = /\b(sow|sowing|seed|seeding|reseed|plant|planting|replant|transplant|transplanting)\b/i;
const PULL_OUT_WORDS = /\bpull(ing)? (out|up)\b|\bremove\b.*\bplants\b/i;

/**
 * True for a task-list entry that is planting work: typed sow / transplant /
 * terminate, or — because tasks made on the task form are mostly typed
 * "custom" — titled like one ("Plant society garlic", "Seed broccoli trays",
 * "Transplant broccoli when ready"). Whole words only, so "planter boxes" and
 * "de-weed" do not count.
 */
export function isPlantingTask(task: { type: string; title: string }): boolean {
  if (PLANTING_TASK_TYPES.includes(task.type)) return true;
  return PLANTING_WORDS.test(task.title) || PULL_OUT_WORDS.test(task.title);
}

/** Catalog category → the `plantings.category` value the table accepts. */
export function plantingCategoryForItem(itemCategory: string | null | undefined): string {
  if (itemCategory === "flowers") return "flowers";
  if (itemCategory === "micros_leaves") return "micro";
  if (itemCategory === "herbs_leaves") return "herbs";
  if (itemCategory === "fruit_veg") return "fruit";
  return "other";
}

// ── Month grid + timeline ────────────────────────────────────────────

/** Milestones of every planting, grouped by date. */
export function eventsByDate(plantings: PlantingRow[]): Record<string, PlantingEvent[]> {
  const out: Record<string, PlantingEvent[]> = {};
  for (const p of plantings) {
    for (const e of plantingEvents(p)) (out[e.date] ??= []).push(e);
  }
  return out;
}

/** A run of whole months starting at (year, 1-indexed month). */
export function timelineWindow(year: number, month: number, monthCount: number): TimelineWindow {
  const months: TimelineMonth[] = [];
  let offset = 0;
  for (let i = 0; i < monthCount; i++) {
    const idx = year * 12 + (month - 1) + i;
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    months.push({
      key: `${y}-${String(m).padStart(2, "0")}`,
      label: MONTH_NAMES[m - 1]!,
      year: y,
      month: m,
      days,
      offset,
    });
    offset += days;
  }
  const first = months[0]!;
  const last = months[months.length - 1]!;
  return {
    start: `${first.key}-01`,
    end: `${last.key}-${String(last.days).padStart(2, "0")}`,
    totalDays: offset,
    months,
  };
}

/** Where a span sits in the window as fractions of its width; null when outside. */
export function spanGeometry(span: DateSpan, window: TimelineWindow): { left: number; width: number } | null {
  const clipped = overlap(span, window);
  if (!clipped) return null;
  const left = diffDays(window.start, clipped.start) / window.totalDays;
  const width = (diffDays(clipped.start, clipped.end) + 1) / window.totalDays;
  return { left, width };
}

/** Where one day sits in the window (its left edge); null when outside. */
export function dayFraction(date: string, window: TimelineWindow): number | null {
  if (date < window.start || date > window.end) return null;
  return diffDays(window.start, date) / window.totalDays;
}
