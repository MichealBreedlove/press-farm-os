/**
 * Harvest lists that finish themselves (Micheal 2026-12-29). Pure: orders in,
 * decisions out. A harvest list is one delivery day, every kitchen together.
 *
 *  - Everything on it accounted for (picked, short or received) but the day
 *    never completed: completed 12 hours after the last change.
 *  - Some items checked, some not: a reminder on the Today page from 12 hours,
 *    and at 48 hours the rest is marked harvested and the day completed.
 *  - Nothing checked at all: a reminder only. That is a list nobody started,
 *    and completing it would log a delivery that may never have happened.
 *
 * The clock starts at the last change to any line, and never before the
 * delivery day itself, so a list picked early stays open to chef additions.
 */
import { FARM_TIMEZONE, addDaysISO, todayPacific } from "@/lib/utils";

export const COMPLETE_AFTER_HOURS = 12;
export const REMIND_AFTER_HOURS = 12;
export const HARVEST_REST_AFTER_HOURS = 48;
/** Nothing checked: wait until the delivery day is over. */
const UNSTARTED_REMIND_AFTER_HOURS = 24;
/** The job runs every two hours, at any minute of its hour. Later than this, it failed. */
const STUCK_AFTER_HOURS = 12;
/** Older days are left alone, so turning this on never rewrites past months. */
export const LOOK_BACK_DAYS = 7;

const HOUR = 3_600_000;

export interface AutoLine {
  id: string;
  picked_at: string | null;
  received_at: string | null;
  is_shorted: boolean | null;
  updated_at: string | null;
}
export interface AutoOrder {
  id: string;
  delivery_date: string;
  status: string;
  order_items: AutoLine[] | null;
}

export type HarvestDayState = "waiting" | "unstarted" | "check" | "complete" | "harvest-rest";
export interface HarvestDay {
  date: string;
  orderIds: string[];
  unchecked: number;
  state: HarvestDayState;
  /** When it completes by itself; null for a list nobody started. */
  dueAt: Date | null;
  /** It should have completed by now and did not. */
  stuck: boolean;
}

/** Midnight Pacific at the start of a date. */
export function startOfDayPacific(date: string): number {
  for (const offset of ["-07:00", "-08:00"]) {
    const at = new Date(`${date}T00:00:00${offset}`);
    const hour = at.toLocaleTimeString("en-US", { timeZone: FARM_TIMEZONE, hour: "2-digit", hourCycle: "h23" });
    if (hour.startsWith("00") && todayPacific(at) === date) return at.getTime();
  }
  return new Date(`${date}T00:00:00-08:00`).getTime();
}

export const autoCompleteSince = (now: Date) => addDaysISO(todayPacific(now), -LOOK_BACK_DAYS);

const accounted = (l: AutoLine) => Boolean(l.picked_at || l.received_at || l.is_shorted);

export function harvestDays(orders: readonly AutoOrder[], now: Date): HarvestDay[] {
  const since = autoCompleteSince(now);
  const today = todayPacific(now);
  const byDate = new Map<string, AutoOrder[]>();
  for (const o of orders) {
    if (o.status !== "submitted" && o.status !== "in_progress") continue;
    if (o.delivery_date < since || o.delivery_date > today || !o.order_items?.length) continue;
    byDate.set(o.delivery_date, [...(byDate.get(o.delivery_date) ?? []), o]);
  }
  return Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => {
    const lines = day.flatMap((o) => o.order_items ?? []);
    const unchecked = lines.filter((l) => !accounted(l)).length;
    const last = Math.max(startOfDayPacific(date), ...lines.flatMap((l) =>
      [l.updated_at, l.picked_at].filter((t): t is string => Boolean(t)).map((t) => Date.parse(t))));
    const hours = (now.getTime() - last) / HOUR;
    const base = { date, orderIds: day.map((o) => o.id), unchecked };
    if (unchecked === lines.length) {
      return { ...base, state: hours >= UNSTARTED_REMIND_AFTER_HOURS ? "unstarted" as const : "waiting" as const, dueAt: null, stuck: false };
    }
    const limit = unchecked === 0 ? COMPLETE_AFTER_HOURS : HARVEST_REST_AFTER_HOURS;
    const state: HarvestDayState = hours >= limit ? (unchecked === 0 ? "complete" : "harvest-rest")
      : unchecked > 0 && hours >= REMIND_AFTER_HOURS ? "check" : "waiting";
    return { ...base, state, dueAt: new Date(last + limit * HOUR), stuck: hours >= limit + STUCK_AFTER_HOURS };
  });
}

export interface HarvestReminder { date: string; text: string }

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** What the Today page says about these days. */
export function harvestReminders(days: readonly HarvestDay[]): HarvestReminder[] {
  return days.flatMap((d) => {
    const items = `${d.unchecked} ${d.unchecked === 1 ? "item" : "items"}`;
    if (d.stuck) return [{ date: d.date, text: `The ${dayLabel(d.date)} harvest list could not be completed automatically. Open it and complete it by hand` }];
    if (d.state === "unstarted") return [{ date: d.date, text: `Double check the ${dayLabel(d.date)} harvest list: nothing on it is checked` }];
    if (d.state !== "check" && d.state !== "harvest-rest") return [];
    const when = d.dueAt!.toLocaleString("en-US", { timeZone: FARM_TIMEZONE, weekday: "short", hour: "numeric", minute: "2-digit" });
    return [{ date: d.date, text: `Double check the ${dayLabel(d.date)} harvest list: ${items} not checked. Marked harvested automatically after ${when}` }];
  });
}
