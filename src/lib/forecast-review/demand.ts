import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { planDemand, type RequestLine } from "@/lib/planning/demand";
import { toRequests, type Ordered } from "@/lib/planning/requests";
import type { ReviewItem } from "./field";

export const kitchens = ["PRESS", "Understudy"] as const;
export type Restaurant = { id: string; slug: string };
const slug = (s: string) => s.trim().toLowerCase().replace(/[-_ ]/g, "");
type Series = Pick<RequestLine, "itemId" | "unit" | "variant">;
const key = (line: Series) => JSON.stringify([line.itemId, line.unit, line.variant]);

function summarize(today: string, items: ReviewItem[], lines: RequestLine[], skipped: number) {
  const catalog = new Map(items.map(item => [item.id, item]));
  const series = new Map<string, RequestLine[]>();
  for (const line of lines) {
    const list = series.get(key(line)) ?? [];
    list.push(line);
    series.set(key(line), list);
  }
  // Bookings are compared with a forecast of REGULAR demand only. Events
  // are added once on their booked date and never establish a recurring rate.
  const history = lines.filter(l => l.day < today && !l.event);
  const forecast = planDemand(history, today, 4).forecast;
  const estimates = new Map(forecast.map(f => [key(f) + "/" + f.week, f.estimate]));
  const tests = [4,3,2,1].map(i => {
    const cutoff = addDays(today, -7*i);
    const result = planDemand(history.filter(l => l.day < cutoff), cutoff, 1);
    return new Map(result.forecast.map(f => [key(f), f.estimate]));
  });
  const output = [];
  for (const [id, group] of series) {
    const { itemId, unit, variant } = group[0];
    const item = catalog.get(itemId)!;
    const past = Array<number>(8).fill(0);
    const booked = Array.from({ length: 4 }, () => ({ regular: 0, events: 0, days: new Map<string,number>() }));
    let short = 0;
    for (const line of group) {
      const w = Math.floor(daysBetween(today, line.day) / 7);
      if (w >= 0 && w < 4) {
        const b = booked[w];
        if (line.event) b.events += line.qty;
        else b.regular += line.qty;
        b.days.set(line.day, (b.days.get(line.day) ?? 0) + line.qty);
      } else if (w >= -8 && w < 0 && !line.event) {
        past[8+w] += line.qty;
        short += line.short;
      }
    }
    const active = past.filter(n => n > 0).length;
    if (!booked.some(b => b.regular || b.events) && (!active || item.is_archived)) continue;
    let tested = 0, absolute = 0, actual = 0;
    tests.forEach((test, i) => {
      const predicted = test.get(id) ?? 0;
      const observed = past[4+i];
      if (observed || predicted) tested++;
      absolute += Math.abs(predicted - observed);
      actual += observed;
    });
    const error = actual && !skipped ? absolute / actual : null;
    const weeks = booked.map((b,i) => {
      const baseline = skipped || item.is_archived ? 0 : estimates.get(id + "/" + i) ?? 0;
      const ordered = b.regular + b.events;
      const extra = Math.max(0, baseline - b.regular);
      const confidence = !baseline ? "Orders only" :
        active >= 6 && tested >= 3 && error !== null && error <= 0.25 ? "Higher confidence" :
        tested >= 3 && error !== null && error <= 0.5 ? "Moderate confidence" : "Low confidence";
      return { ordered, events: b.events, extra, total: ordered + extra, baseline, confidence,
        days: [...b.days].sort(([a],[b]) => a.localeCompare(b)) };
    });
    output.push({ name: item.name, unit, variant, active, past, short, tested, error, weeks });
  }
  return output.sort((a,b) => a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit) || a.variant.localeCompare(b.variant));
}

export function kitchenReview(today: string, items: ReviewItem[], restaurants: Restaurant[], orders: Ordered[],
  events: { order_item_id: string | null }[]) {
  // Never guess a pack when a line omits it and the catalog allows more than one.
  const packs = items.map(i => ({ id:i.id, unit_type:i.unit_type?.includes(",") ? null : i.unit_type }));
  return kitchens.map(name => {
    const matches = restaurants.filter(r => slug(r.slug) === slug(name));
    if (matches.length !== 1) return { name, available: false, skipped: 0, rows: [] };
    const own = orders.filter(o => o.orders.restaurant_id === matches[0].id);
    const { lines, skipped } = toRequests(own, matches, packs, events);
    return { name, available: true, skipped, rows: summarize(today, items, lines, skipped) };
  });
}
