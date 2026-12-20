/**
 * The Monday chef update starts at 4:00 PM Pacific. Admins can move it to
 * 5:00 PM through 10:00 PM, on the hour. The admin page and the automatic
 * sender share these rules and use the farm's time zone year-round.
 *
 * A Vercel Hobby invocation can arrive anywhere in its scheduled UTC hour.
 * Each slot therefore starts on the hour and stays eligible for one hour.
 * In summer 4 PM is Monday 23:00 UTC. In winter it is Tuesday 00:00 UTC.
 */

export const FARM_TZ = "America/Los_Angeles";
export const DEFAULT_SEND_HOUR = 16;
export const DEFAULT_SEND_MINUTE = 0;
const LATE_SLOT_COUNT = 6;
const HOUR_MS = 60 * 60 * 1000;
const WATCHDOG_GRACE_MS = 5 * 60 * 1000;

/** Minutes the farm zone is ahead of UTC at `instant` (−420 PDT, −480 PST). */
function farmOffsetMinutes(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FARM_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/**
 * The UTC instant of `hour:minute` farm-local on calendar day `dateISO`.
 * Two passes settle the zone offset; DST changes on Sundays, so a Monday
 * evening never straddles one.
 */
export function farmLocalToUTC(dateISO: string, hour: number, minute: number): Date {
  const [y, m, d] = dateISO.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, hour, minute, 0, 0);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    guess = wall - farmOffsetMinutes(new Date(guess)) * 60_000;
  }
  return new Date(guess);
}

/** The default send + every later slot, as ISO UTC timestamps, for the
 *  week whose Monday (Pacific) is `mondayISO`. Index 0 is the default. */
export function weeklyUpdateSendSlots(mondayISO: string): string[] {
  const slots: string[] = [];
  for (let i = 0; i <= LATE_SLOT_COUNT; i++) {
    slots.push(farmLocalToUTC(mondayISO, DEFAULT_SEND_HOUR + i, DEFAULT_SEND_MINUTE).toISOString());
  }
  return slots;
}

/** "6:00 PM" in farm time. */
export function slotTimeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: FARM_TZ,
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Only a later slot on this Pacific Monday counts. Previously the admin
 * could choose 4:30 through 10:30 PM. Preserve that choice by rounding up
 * for this week only. The last legacy delay lands at 11 PM (07 UTC in
 * winter), which is never offered as a new choice.
 */
export function activeDelay(sendAfter: string | null | undefined, mondayISO: string): string | null {
  if (!sendAfter) return null;
  const slots = weeklyUpdateSendSlots(mondayISO);
  const saved = Date.parse(sendAfter);
  const later = slots.slice(1).find((slot) => Date.parse(slot) === saved);
  if (later) return later;
  // Each legacy option is exactly half an hour after a current slot.
  const legacy = slots.some((slot) => saved === Date.parse(slot) + HOUR_MS / 2);
  return legacy ? new Date(saved + HOUR_MS / 2).toISOString() : null;
}

/** A slot is never eligible before its start, even by a millisecond. */
export function isSlotFire(nowMs: number, slotIso: string): boolean {
  const start = Date.parse(slotIso);
  return nowMs >= start && nowMs < start + HOUR_MS;
}

/** Log the default invocation even if an admin chose a later slot. */
export function isDefaultSlotFire(nowMs: number, mondayISO: string): boolean {
  return isSlotFire(nowMs, weeklyUpdateSendSlots(mondayISO)[0]!);
}

export type CronSendDecision = "send" | "wait" | "idle";

interface ScheduleOptions {
  nowMs: number;
  mondayISO: string;
  sendAfter: string | null | undefined;
}

function targetSlot({ mondayISO, sendAfter }: ScheduleOptions): string {
  return activeDelay(sendAfter, mondayISO) ?? weeklyUpdateSendSlots(mondayISO)[0]!;
}

/** The route separately checks postponement, recipients and prior sends. */
export function weeklyUpdateCronDecision(opts: ScheduleOptions): CronSendDecision {
  if (new Date(opts.mondayISO + "T12:00:00Z").getUTCDay() !== 1) return "idle";
  const target = targetSlot(opts);
  if (isSlotFire(opts.nowMs, target)) return "send";
  return opts.nowMs < Date.parse(target) ? "wait" : "idle";
}

/**
 * The late watchdog runs on Tuesday morning in Pacific time. Look back
 * to the Monday it is checking. Use calendar days so that a DST change
 * between Monday and today cannot shift the date.
 */
export function watchdogMondayISO(nowMs: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FARM_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const day = new Date(Date.UTC(get("year"), get("month") - 1, get("day")));
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

/** Let the full hour elapse, plus time for a last-minute send to finish. */
export function watchdogShouldWait(opts: ScheduleOptions): boolean {
  return opts.nowMs < Date.parse(targetSlot(opts)) + HOUR_MS + WATCHDOG_GRACE_MS;
}
