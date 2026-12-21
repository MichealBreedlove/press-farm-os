import { UNIT_TYPES } from "@/lib/constants";
import { addDays } from "@/lib/forecasting/dates";

export function day(date: string) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", day: "numeric", month: "short" });
}
export function weekLabel(today: string, week: number) {
  const start = addDays(today, week * 7);
  return day(start) + " – " + day(addDays(start, 6));
}
export function unitName(unit: string) {
  return UNIT_TYPES.find(u => u.value === unit)?.description ?? unit.toUpperCase();
}
export function qty(n: number) {
  return n > 0 && n < 0.01 ? "<0.01" : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
export const control = "mt-1 block w-full min-w-0 min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 focus:ring-2 focus:ring-farm-green";
