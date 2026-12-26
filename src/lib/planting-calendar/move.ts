/**
 * Planting calendar — moving a planting by dragging its bar. A drag moves
 * every date together (`shiftPlanting`); this says how far it may go.
 * Pure; tested in tests/lib/planting-calendar-move.test.ts.
 */

import { diffDays, isIsoDate, plantingEvents, plantingSpan } from "./compute";
import type { DateSpan, PlantingRow } from "./types";

/** The fewest and most days a planting may move (min <= 0 <= max). */
export interface MoveLimits {
  min: number;
  max: number;
}

/**
 * The most days later a planting may move, or null when it may not move at
 * all (pulled out or cancelled: its dates are history). A step recorded as
 * done cannot land after today, so a sown planting can be corrected but not
 * sent into the future. Infinity when nothing has happened yet.
 */
export function latestMove(p: PlantingRow, today: string): number | null {
  if (p.status === "terminated" || p.status === "cancelled" || !plantingSpan(p)) return null;
  const room = plantingEvents(p)
    .filter((e) => e.done)
    .map((e) => Math.max(0, diffDays(e.date, today)));
  return Math.min(Number.POSITIVE_INFINITY, ...room);
}

/** Limits for one drag: `latest`, and at least one day of the bar stays inside the months on screen. */
export function dragLimits(span: DateSpan, win: DateSpan, latest: number): MoveLimits {
  return {
    min: Math.min(0, diffDays(span.end, win.start)),
    max: Math.max(0, Math.min(latest, diffDays(span.start, win.end))),
  };
}

export function clampMove(days: number, limits: MoveLimits): number {
  return Math.min(limits.max, Math.max(limits.min, Math.round(days))) || 0;
}

/** What the first day of a planting's bar is: "Sow", "Sown", "Transplant" or "Harvest". */
export function startWord(p: PlantingRow): string {
  if (isIsoDate(p.sow_date)) return plantingEvents(p).some((e) => e.kind === "sow" && e.done) ? "Sown" : "Sow";
  return isIsoDate(p.transplant_date) ? "Transplant" : "Harvest";
}

/** "1 day later", "12 days earlier", "same day". */
export function moveText(days: number): string {
  if (days === 0) return "same day";
  const n = Math.abs(days);
  return `${n} day${n === 1 ? "" : "s"} ${days > 0 ? "later" : "earlier"}`;
}
