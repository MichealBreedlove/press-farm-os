/**
 * Press Farm OS — Shared Utilities
 */

import { type ClassValue, clsx } from "clsx";

/** Tailwind class merging helper (clsx without twMerge for now) */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

/**
 * Format a date string for display.
 * @example formatDeliveryDate("2026-03-19") → "Thursday, Mar 19"
 */
export function formatDeliveryDate(dateStr: string): string {
  const date = new Date(dateStr + "T12:00:00"); // noon UTC to avoid timezone issues
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

/**
 * Format a date as a short label.
 * @example formatDateShort("2026-03-19") → "Thu, Mar 19"
 */
export function formatDateShort(dateStr: string): string {
  const date = new Date(dateStr + "T12:00:00");
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * Format currency for display (cents precision).
 * @example formatCurrency(1234.5) → "$1,234.50"
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

/**
 * Format currency rounded to whole dollars — the dashboard / report convention
 * where cents are noise. Byte-identical to the `maximumFractionDigits: 0`
 * formatter that was previously redefined as a local `fmt()` in ~half a dozen
 * report and dashboard files.
 * @example formatCurrencyWhole(1234.5) → "$1,235"
 */
export function formatCurrencyWhole(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format a decimal quantity for display (trim trailing zeros).
 * @example formatQty(1.5) → "1.5"
 * @example formatQty(2.0) → "2"
 */
export function formatQty(qty: number): string {
  return qty % 1 === 0 ? qty.toString() : qty.toFixed(1);
}

/**
 * Get the next upcoming delivery dates (Thu/Sat/Mon) from today.
 * Returns the next N delivery dates.
 */
export function getNextDeliveryDates(count = 3): Date[] {
  const deliveryDays = [1, 4, 6]; // Mon=1, Thu=4, Sat=6 (JS: Sun=0)
  const dates: Date[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let current = new Date(today);
  while (dates.length < count) {
    current.setDate(current.getDate() + 1);
    if (deliveryDays.includes(current.getDay())) {
      dates.push(new Date(current));
    }
  }
  return dates;
}

/**
 * Format a date as YYYY-MM-DD (ISO date string).
 */
export function toISODate(date: Date): string {
  return date.toISOString().split("T")[0];
}

/**
 * The farm's timezone. EVERY user-facing timestamp and every "what date is
 * it now" computation must pin this zone explicitly — server components run
 * in UTC on Vercel, and even in the browser `toISOString()` is UTC, so an
 * unpinned format shows times 7–8h off and dates flip to tomorrow at 4–5pm
 * Pacific.
 */
export const FARM_TIMEZONE = "America/Los_Angeles";

/**
 * Today's date (YYYY-MM-DD) in the farm's timezone (America/Los_Angeles).
 * Use this instead of `new Date().toISOString().split("T")[0]` for any
 * "is this date today/past/future" check — UTC flips to the next day at
 * 4–5pm Pacific, exactly when chefs are ordering for tomorrow.
 */
export function todayPacific(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: FARM_TIMEZONE });
}

/**
 * Add (or subtract) whole days to a YYYY-MM-DD string.
 * @example addDaysISO("2026-07-25", 2) → "2026-07-27"
 */
export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T12:00:00Z"); // noon-UTC anchor — DST-immune
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split("T")[0]!;
}

/**
 * Format a timestamp's time-of-day in farm-local time.
 * @example formatTimePacific("2026-07-26T00:37:00Z") → "5:37 PM"
 */
export function formatTimePacific(ts: string | Date): string {
  return new Date(ts).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: FARM_TIMEZONE,
  });
}

/**
 * Format a full timestamp in farm-local time.
 * @example formatDateTimePacific("2026-07-26T00:37:00Z") → "Jul 25, 5:37 PM"
 * @example formatDateTimePacific(ts, { weekday: true }) → "Sat, Jul 25, 5:37 PM"
 */
export function formatDateTimePacific(
  ts: string | Date,
  opts?: { weekday?: boolean },
): string {
  return new Date(ts).toLocaleString("en-US", {
    ...(opts?.weekday ? { weekday: "short" as const } : {}),
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: FARM_TIMEZONE,
  });
}

/**
 * Chef ordering cutoff, farm-local (America/Los_Angeles). At/after this time,
 * TODAY's date is no longer orderable — harvest for today already happened, so
 * an afternoon/evening order must land on the next harvest day.
 * (Micheal, 2026-09-15: moved from 5:00 PM to 3:30 PM.)
 */
export const ORDER_CUTOFF_HOUR_PACIFIC = 15;
export const ORDER_CUTOFF_MINUTE_PACIFIC = 30;
/** Human label for the cutoff, for chef-facing copy. */
export const ORDER_CUTOFF_LABEL = "3:30 PM";

/**
 * Earliest delivery date (YYYY-MM-DD) a chef may order for right now.
 * Before the cutoff (3:30 PM Pacific) this is today; at/after it it's
 * tomorrow, so a late order can never target a harvest day that's already
 * over. `now` is injectable for tests.
 */
export function minOrderableDatePacific(now: Date = new Date()): string {
  const today = now.toLocaleDateString("en-CA", { timeZone: FARM_TIMEZONE });
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FARM_TIMEZONE,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const minutesNow = hour * 60 + minute;
  const cutoff = ORDER_CUTOFF_HOUR_PACIFIC * 60 + ORDER_CUTOFF_MINUTE_PACIFIC;
  return minutesNow < cutoff ? today : addDaysISO(today, 1);
}

/** True when `dateStr` is still orderable today but will close at the cutoff. */
export function closesTodayPacific(dateStr: string, now: Date = new Date()): boolean {
  const today = now.toLocaleDateString("en-CA", { timeZone: FARM_TIMEZONE });
  return dateStr === today && minOrderableDatePacific(now) === today;
}

/**
 * Get month/year label for reporting.
 * @example formatMonthYear("2026-02-01") → "February 2026"
 */
export function formatMonthYear(dateStr: string): string {
  const date = new Date(dateStr + "T12:00:00");
  return date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

/**
 * Determine quarter from a date string.
 * @example getQuarter("2026-03-19") → "Q1 2026"
 */
export function getQuarter(dateStr: string): string {
  const date = new Date(dateStr + "T12:00:00");
  const month = date.getMonth(); // 0-based
  const quarter = Math.floor(month / 3) + 1;
  return `Q${quarter} ${date.getFullYear()}`;
}

/**
 * Calculate percentage change between two values.
 */
export function percentChange(prev: number, curr: number): number {
  if (prev === 0) return 0;
  return ((curr - prev) / prev) * 100;
}

/**
 * Format percentage change with sign.
 * @example formatPercentChange(15.5) → "+15.5%"
 */
export function formatPercentChange(change: number): string {
  const sign = change >= 0 ? "+" : "";
  return `${sign}${change.toFixed(1)}%`;
}

/** Parse a comma-separated unit_type field into individual unit codes. */
export function parseUnits(unitType: string | null | undefined): string[] {
  return String(unitType ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
}

/**
 * Resolve the price an item charges for a particular unit (and optional size).
 * Lookup order: items.size_prices[size] → items.unit_prices[unit] →
 * items.default_price → null. A size price is the most specific tier (e.g.
 * Nasturtium "Palm"); items without a matching size_prices entry resolve by
 * unit exactly as before.
 */
export function priceForUnit(
  item: {
    default_price?: number | null;
    unit_prices?: Record<string, number> | null;
    size_prices?: Record<string, number> | null;
  },
  unit: string | null | undefined,
  size?: string | null | undefined,
): number | null {
  const u = (unit ?? "").trim();
  const s = (size ?? "").trim();
  const sizeMap = item.size_prices ?? null;
  if (s && sizeMap && typeof sizeMap[s] === "number") return sizeMap[s];
  const map = item.unit_prices ?? null;
  if (u && map && typeof map[u] === "number") return map[u];
  return item.default_price ?? null;
}

// Natural (numeric-aware) name comparison: "ST2" before "ST10", "U9" before "U10".
// Postgres ORDER BY name is plain text order, which interleaves the tens.
const naturalCollator = new Intl.Collator("en-US", { numeric: true, sensitivity: "base" });
export function compareNatural(a: string, b: string): number {
  return naturalCollator.compare(a ?? "", b ?? "");
}

// Planter-box list order: walking order (sort_order, nulls last), then natural name.
export function comparePlanterBoxes(
  a: { sort_order?: number | null; name: string },
  b: { sort_order?: number | null; name: string },
): number {
  const sa = a.sort_order ?? Number.POSITIVE_INFINITY;
  const sb = b.sort_order ?? Number.POSITIVE_INFINITY;
  if (sa !== sb) return sa < sb ? -1 : 1;
  return compareNatural(a.name, b.name);
}
