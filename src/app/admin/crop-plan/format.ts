/** Display helpers for the planting calendar. Dates are date-only, so UTC-anchored. */

import type { PlantingRow } from "@/lib/planting-calendar";

/** "Wed, Feb 10" — with `withYear`, "Wed, Feb 10, 2027". */
export function shortDate(iso: string, withYear = false): string {
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  });
}

/** "Feb 10" */
export function monthDay(iso: string): string {
  return new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "2/10" — the tight form printed under timeline bars. */
export function slashDate(iso: string): string {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/** "Feb 10", or "Feb 10 ’27" when the date is not in `thisYear`. */
export function monthDayYear(iso: string, thisYear: number): string {
  const year = Number(iso.slice(0, 4));
  return year === thisYear ? monthDay(iso) : `${monthDay(iso)} ’${String(year).slice(2)}`;
}

/** "Sow Nov 22 → Transplant Dec 7 → Harvest Jan 21 – Feb 20". */
export function plantingDateLine(
  p: Pick<PlantingRow, "sow_date" | "transplant_date" | "harvest_start" | "harvest_end" | "termination_date">,
  thisYear: number,
): string {
  const d = (iso: string) => monthDayYear(iso, thisYear);
  const tray = !!(p.sow_date && p.transplant_date && p.sow_date < p.transplant_date);
  const parts: string[] = [];
  if (p.sow_date) parts.push(`Sow ${d(p.sow_date)}`);
  if (p.transplant_date && (tray || !p.sow_date)) parts.push(`Transplant ${d(p.transplant_date)}`);
  if (p.harvest_start) parts.push(`Harvest ${d(p.harvest_start)}${p.harvest_end ? ` – ${d(p.harvest_end)}` : ""}`);
  if (p.termination_date && p.termination_date !== p.harvest_end) parts.push(`Out ${d(p.termination_date)}`);
  return parts.join(" → ") || "No dates yet";
}

/** "today", "tomorrow", "in 9 days", "3 days late". */
export function relativeDays(inDays: number): string {
  if (inDays === 0) return "today";
  if (inDays === 1) return "tomorrow";
  if (inDays === -1) return "1 day late";
  return inDays > 0 ? `in ${inDays} days` : `${-inDays} days late`;
}

/** Chip used for every pick-one control on the calendar (44px touch target). */
export function chipClass(active: boolean): string {
  return `min-h-[44px] px-3 rounded-md border text-sm font-medium transition-colors ${
    active
      ? "bg-farm-green text-white border-farm-green"
      : "bg-white text-farm-dark border-pf-master-gold/30 hover:bg-farm-cream"
  }`;
}
