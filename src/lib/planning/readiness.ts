import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { flags, weatherFor, type Outlook, type WeatherFlag } from "@/lib/operations/weather";
import type { RequestLine } from "./demand";
import type { Balance, PlanningData } from "./plan";
import { portion, type Supply } from "./supply";

type History = { weeks: number; quantity: number; short: number; last: string };
export type PackHistory = Record<string, History>;

// A pack-wide description of past orders, separate from the kitchen/selection
// forecasts. Send only aggregates to the page. Events never establish repeat use.
export function recentRequests(lines: RequestLine[], today: string): PackHistory {
  const from = addDays(today, -56);
  const packs = new Map<string, { history: History; weeks: Set<number> }>();
  for (const line of lines) {
    if (line.event || line.kitchen === "events" || line.day < from || line.day >= today ||
      !Number.isFinite(line.qty) || line.qty <= 0) continue;
    const index = Math.floor(daysBetween(from, line.day) / 7);
    if (!Number.isInteger(index) || index < 0 || index > 7) continue;
    const id = line.itemId + "/" + line.unit;
    const pack = packs.get(id) ?? { history: { weeks: 0, quantity: 0, short: 0, last: line.day }, weeks: new Set<number>() };
    pack.weeks.add(index);
    pack.history.weeks = pack.weeks.size;
    pack.history.quantity += line.qty;
    if (Number.isFinite(line.short)) pack.history.short += Math.min(line.qty, Math.max(0, line.short));
    if (line.day > pack.history.last) pack.history.last = line.day;
    packs.set(id, pack);
  }
  return Object.fromEntries([...packs].map(([id, pack]) => [id, pack.history]));
}

type Deadline = {
  day: string; required: number; available: number | null; gap: number | null; wholePacks: boolean; kitchens: string[];
};

// Use the first delivery at risk, otherwise the first delivery. Accumulate
// confirmed requests across the week before comparing each date. No carry-in
// from another week and no assumption that a weekly trial is ready on day one.
export function firstCheck(bookings: RequestLine[], sources: Supply[], today: string,
  start: string, unit: string, weeklySupply: number | null): Deadline | null {
  const dates = new Map<string, { quantity: number; kitchens: Set<string> }>();
  for (const b of bookings) {
    const entry = dates.get(b.day) ?? { quantity: 0, kitchens: new Set<string>() };
    entry.quantity += b.qty;
    entry.kitchens.add(b.kitchen);
    dates.set(b.day, entry);
  }
  let first: Deadline | null = null;
  let required = 0;
  for (const day of [...dates.keys()].sort()) {
    const entry = dates.get(day)!;
    required += entry.quantity;
    const amount = sources.reduce((n, w) => n + (w.yields[unit] ?? 0) * portion(w, today, start, day), 0);
    // Never promise a fraction of a container against a full-pack order.
    // Actual orders, field rates and the weekly model retain their precision.
    const wholePacks = Number.isInteger(required) &&
      ["ea", "sm", "lg", "gb", "bu", "qt", "pt", "bx", "cs", "kit"].includes(unit);
    const available = weeklySupply == null || !Number.isFinite(amount) || amount < 0 ? null :
      wholePacks ? Math.floor(amount + 1e-8) : amount;
    const gap = available == null ? null : required > available + 1e-8 ? required - available : 0;
    const check = { day, required, available, gap, wholePacks, kitchens: [...entry.kitchens] };
    if (gap == null || gap > 0) return check;
    first ??= check;
  }
  return first;
}

type Alert = { site: "farm" | "press" | "understudy"; town: string; day: string; flag: WeatherFlag };

// Outdoor outlooks are tied to where the crop grows, never the destination
// kitchen. A weather warning prompts a field check. It cannot change the yield.
function weatherChecks(sources: Supply[], outlooks: Outlook[], today: string, row: Balance) {
  const alerts: Alert[] = [];
  const seen = new Set<string>();
  let known = 0;
  for (const w of sources) {
    const site = w.site;
    if (w.source !== "Field" || (site !== "farm" && site !== "press" && site !== "understudy")) continue;
    const outlook = weatherFor(site, outlooks)[0];
    for (let i = 0; i < 3; i++) {
      const day = addDays(today, i);
      const key = site + "/" + day;
      if (day < row.start || day > row.end || !w.start || !w.end || day < w.start || day > w.end || seen.has(key)) continue;
      seen.add(key);
      const reading = outlook?.days.find(d => d.day === day);
      if (!reading || !outlook) continue;
      known++;
      for (const flag of flags(reading)) alerts.push({ site, town: outlook.town, day, flag });
    }
  }
  alerts.sort((a,b) => a.day.localeCompare(b.day) || a.site.localeCompare(b.site));
  return { alerts, expected: seen.size, known };
}

export function readiness(data: PlanningData, row: Balance) {
  const sources = data.windows.filter(w => w.itemId === row.item.id &&
    (!w.start || w.start <= row.end) && (!w.end || w.end >= row.start) &&
    (w.check || w.yields[row.unit] != null));
  const contributing = sources.filter(w => !w.check && portion(w, data.today, row.start, row.end) > 0);
  const measured = contributing.filter(w => w.measured?.unit === row.unit).length;
  const reference = contributing.length === 1 && contributing[0].reference?.unit === row.unit
    ? contributing[0].reference : undefined;
  return {
    deadline: firstCheck(row.bookings, sources, data.today, row.start, row.unit, row.supply),
    additional: Math.max(0, row.need - row.booked),
    history: data.packHistory?.[row.id],
    yieldEvidence: { measured, total: contributing.length, reference },
    weather: weatherChecks(sources, data.weather ?? [], data.today, row),
  };
}
