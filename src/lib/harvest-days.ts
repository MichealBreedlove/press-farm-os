import { isIsoDate } from "@/lib/planting-calendar/compute";

export type HarvestTab = "harvest" | "tasks";
export type OpenDay = { delivery_date: string; status: string };

export function harvestTab(tab: unknown, date: unknown): HarvestTab {
  return tab === "harvest" || (date != null && tab !== "tasks") ? "harvest" : "tasks";
}

export function harvestTabUrl(href: string, tab: HarvestTab, date: string | null) {
  const url = new URL(href);
  url.searchParams.set("tab", tab);
  // On an invalid link, keep the warning until a real date is chosen.
  if (date) url.searchParams.set("date", date);
  return url;
}

/**
 * The regular schedule controls the default. A future booking, including an
 * event, must be reachable without silently moving work to a different day.
 * Only dates leave the server, never order IDs, kitchen notes or prices.
 */
export function harvestDays(today: string, nearby: readonly string[], orders: readonly OpenDay[], requested: unknown) {
  const valid = (d: unknown): d is string => isIsoDate(d) && !d.startsWith("0000-");
  const schedule = [...new Set(nearby.filter(valid))].sort();
  const fallback = schedule.find(d => d >= today) ?? schedule[schedule.length - 1] ?? today;
  const invalidDate = requested != null && !valid(requested);
  const date = valid(requested) ? requested : fallback;
  const orderDates = [...new Set(orders.filter(o =>
    (o.status === "submitted" || o.status === "in_progress") && valid(o.delivery_date)
  ).map(o => o.delivery_date))].sort();
  const dates = [...new Set([...schedule, ...orderDates, date])].sort();
  return { date, dates, orderDates, invalidDate };
}
