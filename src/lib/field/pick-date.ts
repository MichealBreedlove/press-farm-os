import { todayPacific } from "@/lib/utils";

/** Pending checks carry the original tap time. Older clients may omit it. */
export function pickDate(time: unknown, now = Date.now()): string | null {
  if (time === undefined) return todayPacific(new Date(now));
  if (typeof time !== "number" || !Number.isSafeInteger(time) ||
      time < Date.UTC(2020, 0, 1) || time > now + 5 * 60_000) return null;
  return todayPacific(new Date(Math.min(time, now)));
}
