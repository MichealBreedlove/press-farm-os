/** Display helpers for the planting calendar. Dates are date-only, so UTC-anchored. */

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
