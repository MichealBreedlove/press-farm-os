/**
 * Planting calendar — the field's shape and how much of each row is taken.
 * Rows per quadrant and how long a row is live in farm_settings
 * (`field_layout`, JSON); a planting says how many feet of each of its rows
 * it uses (`bed_feet`). Pure; tested in tests/lib/planting-calendar-layout.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { fieldSpan, parseRows } from "./compute";
import type { DateSpan, LaneGroup, PlantingRow, TimelineWindow } from "./types";

export interface QuadrantLayout {
  /** Numbered rows in the quadrant. */
  rows: number;
  /** Length of one row in feet; null when it has not been measured. */
  rowFeet: number | null;
}

export interface FieldLayout {
  quadrants: Record<number, QuadrantLayout>;
}

/**
 * Tallent Lane as Micheal described it on 2026-12-07: the rows on the left
 * (Quadrants 1 and 3) are about 25 ft long, the rows on the right (2 and 4)
 * about 28 ft. The row COUNTS are still the 12 / 12 / 13 / 18 the calendar
 * went live with — he has not confirmed them; they are edited on the page.
 */
export const DEFAULT_FIELD_LAYOUT: FieldLayout = {
  quadrants: {
    1: { rows: 12, rowFeet: 25 },
    2: { rows: 12, rowFeet: 28 },
    3: { rows: 13, rowFeet: 25 },
    4: { rows: 18, rowFeet: 28 },
  },
};

/**
 * Rows wider than the usual 30 inches, by lane key, and how many times a normal
 * row's planting lines they hold. Quadrant 4 row 5 has 4 water lines where every
 * other row has 2 (Micheal, 2026-12-27); that it holds twice the planting lines
 * is an assumption.
 */
export const WIDE_ROWS: Record<string, number> = { "q4:r5": 2 };

/** How many normal rows' worth of planting lines a planting's rows hold, on average: 1 unless one is a wide row. */
export function lineFactor(p: Pick<PlantingRow, "location_quadrant" | "location_rows">): number {
  const rows = p.location_quadrant ? parseRows(p.location_rows) : [];
  if (rows.length === 0) return 1;
  return rows.reduce((sum, r) => sum + (WIDE_ROWS[`q${p.location_quadrant}:r${r}`] ?? 1), 0) / rows.length;
}

const MAX_QUADRANT = 20;
const MAX_ROWS = 60;
const MAX_ROW_FEET = 500;

function wholeNumber(value: unknown, min: number, max: number): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function feet(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > MAX_ROW_FEET) return null;
  return Math.round(n * 10) / 10;
}

/** Keeps the quadrants that make sense (1–20, 1–60 rows); a bad row length becomes "not measured". */
export function sanitizeFieldLayout(raw: unknown): FieldLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const source = (raw as { quadrants?: unknown }).quadrants;
  if (!source || typeof source !== "object") return null;
  const quadrants: Record<number, QuadrantLayout> = {};
  for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
    const q = wholeNumber(key, 1, MAX_QUADRANT);
    if (q === null || !value || typeof value !== "object") continue;
    const v = value as { rows?: unknown; rowFeet?: unknown };
    const rows = wholeNumber(v.rows, 1, MAX_ROWS);
    if (rows === null) continue;
    quadrants[q] = { rows, rowFeet: feet(v.rowFeet) };
  }
  return Object.keys(quadrants).length > 0 ? { quadrants } : null;
}

/** The layout saved in farm_settings (`field_layout`), or the default when nothing usable is there. */
export function parseFieldLayout(value: string | null | undefined): FieldLayout {
  if (!value) return DEFAULT_FIELD_LAYOUT;
  try {
    return sanitizeFieldLayout(JSON.parse(value)) ?? DEFAULT_FIELD_LAYOUT;
  } catch {
    return DEFAULT_FIELD_LAYOUT;
  }
}

/** Rows per quadrant — the shape `buildLaneGroups` takes. */
export function rowsByQuadrant(layout: FieldLayout): Record<number, number> {
  return Object.fromEntries(Object.entries(layout.quadrants).map(([q, v]) => [Number(q), v.rows]));
}

/** "q2:r5" → { quadrant: 2, row: 5 }; anything else → null. */
export function parseRowLaneKey(key: string): { quadrant: number; row: number } | null {
  const m = /^q(\d+):r(\d+)$/.exec(key);
  return m ? { quadrant: Number(m[1]), row: Number(m[2]) } : null;
}

/** Length of the row a lane stands for, when the lane is a numbered row with a measured length. */
export function rowFeetFor(laneKey: string, layout: FieldLayout): number | null {
  const row = parseRowLaneKey(laneKey);
  return row ? (layout.quadrants[row.quadrant]?.rowFeet ?? null) : null;
}

/**
 * Feet of EACH of its rows a planting takes. `bed_feet` when it is set;
 * otherwise an amount entered in row feet ("5 feet of row" on the sow
 * tasks) is read the same way. null = it has the whole row.
 */
export function feetPerRow(p: Pick<PlantingRow, "bed_feet" | "quantity" | "quantity_unit">): number | null {
  if (typeof p.bed_feet === "number" && p.bed_feet > 0) return p.bed_feet;
  if (p.quantity_unit === "row_ft" && typeof p.quantity === "number" && p.quantity > 0) return p.quantity;
  return null;
}

/** "Shiso (backup if no Siam Queen)": a stand-in for the crop above it. Only one of the two gets planted, so it takes no room of its own. */
export function isBackup(p: Pick<PlantingRow, "crop_name">): boolean {
  return /\(backup\b/i.test(p.crop_name);
}

/**
 * Feet of one row in use on one day. A planting with no feet entered takes
 * the whole row — but several sowings of the SAME crop with no feet count
 * once, because that is how successions share a row. With no row length on
 * record every planting is a whole row, measured in rows (1 = full).
 */
function usedOn(list: PlantingRow[], date: string, rowFeet: number | null): number {
  const whole = rowFeet ?? 1;
  let used = 0;
  const wholeRowCrops = new Set<string>();
  for (const p of list) {
    if (isBackup(p)) continue;
    const span = fieldSpan(p);
    if (!span || span.start > date || date > span.end) continue;
    const ft = rowFeet === null ? null : feetPerRow(p);
    if (ft === null) wholeRowCrops.add(p.crop_name.trim().toLowerCase());
    else used += ft;
  }
  return used + wholeRowCrops.size * whole;
}

/** The days on which what is in a row can change: every planting's first day in the ground and the day after its last. */
function changeDays(list: PlantingRow[], within?: DateSpan): string[] {
  const days = new Set<string>();
  if (within) days.add(within.start);
  for (const p of list) {
    const span = fieldSpan(p);
    if (!span) continue;
    for (const d of [span.start, addDaysISO(span.end, 1)]) {
      if (!within || (d >= within.start && d <= within.end)) days.add(d);
    }
  }
  return Array.from(days).sort();
}

export interface RowUse {
  /** Feet in use (rows, when the row has no length on record). */
  used: number;
  /** The row's length in feet, or null when it has not been measured. */
  rowFeet: number | null;
}

/** For every numbered row with something in the ground on `date`: how much of it is taken. */
export function rowUseOn(plantings: PlantingRow[], groups: LaneGroup[], layout: FieldLayout, date: string): Record<string, RowUse> {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: Record<string, RowUse> = {};
  for (const group of groups) {
    for (const lane of group.lanes) {
      if (!lane.isRow || lane.plantingIds.length === 0) continue;
      const rowFeet = rowFeetFor(lane.key, layout);
      const used = usedOn(lane.plantingIds.flatMap((id) => byId.get(id) ?? []), date, rowFeet);
      if (used > 0) out[lane.key] = { used, rowFeet };
    }
  }
  return out;
}

/** A numbered row with more booked into it than it has room for. */
export interface RowOverflow {
  laneKey: string;
  laneLabel: string;
  /** The first stretch of days the row is over. */
  span: DateSpan;
  /** The most booked on any day of that stretch, in feet (rows when there is no length on record). */
  used: number;
  rowFeet: number | null;
  /** The plantings in the row during that stretch. */
  plantingIds: string[];
}

/**
 * Rows that are over-planted. With feet on record a row is over when more
 * feet are booked than it is long; several crops fit in one row as long as
 * they add up. Without feet this is the old rule: two different crops in one
 * row on the same days.
 */
export function findRowOverflows(plantings: PlantingRow[], groups: LaneGroup[], layout: FieldLayout): RowOverflow[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: RowOverflow[] = [];
  for (const group of groups) {
    for (const lane of group.lanes) {
      if (!lane.isRow || lane.plantingIds.length < 2) continue;
      const list = lane.plantingIds.flatMap((id) => byId.get(id) ?? []);
      const rowFeet = rowFeetFor(lane.key, layout);
      const limit = rowFeet ?? 1;
      const days = changeDays(list);
      let start: string | null = null;
      let peak = 0;
      for (let i = 0; i < days.length; i++) {
        const used = usedOn(list, days[i]!, rowFeet);
        if (used > limit + 1e-6) {
          start ??= days[i]!;
          peak = Math.max(peak, used);
          continue;
        }
        if (start) {
          const span = { start, end: addDaysISO(days[i]!, -1) };
          out.push({
            laneKey: lane.key,
            laneLabel: `${group.label} · ${lane.label}`,
            span,
            used: peak,
            rowFeet,
            plantingIds: list
              .filter((p) => {
                const s = fieldSpan(p);
                return !!s && s.start <= span.end && span.start <= s.end;
              })
              .map((p) => p.id),
          });
          break;
        }
      }
    }
  }
  return out;
}

export interface RowRoom {
  quadrant: number;
  row: number;
  laneKey: string;
  /** Feet left on the tightest day of the stretch; null when the row has no length on record (it is simply empty). */
  free: number | null;
}

/**
 * Numbered rows that can take a planting for the whole of `span`. `feet` is
 * how much of the row it needs; null = the whole row. A row with no length
 * on record only qualifies when nothing else is in it. `excludeId` is the
 * planting being moved, so it does not block its own row.
 */
export function rowsWithRoom(
  plantings: PlantingRow[],
  groups: LaneGroup[],
  layout: FieldLayout,
  span: DateSpan,
  feet: number | null,
  excludeId?: string,
): RowRoom[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: RowRoom[] = [];
  for (const group of groups) {
    for (const lane of group.lanes) {
      const row = lane.isRow ? parseRowLaneKey(lane.key) : null;
      if (!row) continue;
      const list = lane.plantingIds.flatMap((id) => (id === excludeId ? [] : (byId.get(id) ?? [])));
      const rowFeet = rowFeetFor(lane.key, layout);
      let peak = 0;
      for (const day of changeDays(list, span)) peak = Math.max(peak, usedOn(list, day, rowFeet));
      if (rowFeet === null) {
        if (peak === 0) out.push({ ...row, laneKey: lane.key, free: null });
        continue;
      }
      const free = Math.round((rowFeet - peak) * 10) / 10;
      const need = feet ?? rowFeet;
      if (free >= need - 1e-6 && need <= rowFeet + 1e-6) out.push({ ...row, laneKey: lane.key, free });
    }
  }
  return out;
}

/**
 * How full a quadrant is, week by week across a window: one sample per
 * Monday (plus the window's first day), as the share of its row feet in use
 * (0–1; capped at 1). Rows with no length on record count as a row each.
 */
export function quadrantFill(
  plantings: PlantingRow[],
  group: LaneGroup,
  layout: FieldLayout,
  win: TimelineWindow,
): { date: string; share: number }[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const rows = group.lanes.filter((l) => l.isRow);
  if (rows.length === 0) return [];
  const lists = rows.map((lane) => ({
    rowFeet: rowFeetFor(lane.key, layout),
    list: lane.plantingIds.flatMap((id) => byId.get(id) ?? []),
  }));
  const total = lists.reduce((sum, r) => sum + (r.rowFeet ?? 1), 0);
  const out: { date: string; share: number }[] = [];
  const dow = new Date(win.start + "T12:00:00Z").getUTCDay();
  const days = [win.start];
  for (let d = addDaysISO(win.start, (8 - dow) % 7 || 7); d <= win.end; d = addDaysISO(d, 7)) days.push(d);
  for (const date of days) {
    let used = 0;
    for (const r of lists) used += Math.min(usedOn(r.list, date, r.rowFeet), r.rowFeet ?? 1);
    out.push({ date, share: total > 0 ? Math.min(1, used / total) : 0 });
  }
  return out;
}

/** "12.5" → "12.5", "25" → "25": feet without a trailing ".0". */
export function feetText(value: number): string {
  return String(Math.round(value * 10) / 10);
}
