export type RequestLine = {
  day: string;
  kitchen: string;
  itemId: string;
  unit: string;
  variant: string;
  qty: number;
  short: number;
  event: boolean;
};

type Key = Pick<RequestLine, "kitchen" | "itemId" | "unit" | "variant">;

export type Demand = Key & {
  week: number;
  booked: number;
  eventQty: number;
  estimate: number;
  historyWeeks: number;
  /** Prior eight weeks' unmet regular requests. Count once across the horizon. */
  short: number;
  seasonal: boolean;
};

type Bucket = { regular: number; events: number; short: number };
type Series = { key: Key; weeks: Map<number, Bucket> };

// Inputs are Pacific calendar dates. UTC midnight keeps the buckets seven dates
// wide even when a clock changes. Negative indices are complete past weeks.
function groupRequests(lines: RequestLine[], today: string) {
  const groups = new Map<string, Series>();
  const start = Date.parse(today + "T00:00:00Z");
  for (const { day, kitchen, itemId, unit, variant, qty, short, event } of lines) {
    const week = Math.floor((Date.parse(day + "T00:00:00Z") - start) / 604_800_000);
    if (!Number.isFinite(week) || !Number.isFinite(qty) || qty <= 0) continue;
    const id = JSON.stringify([kitchen, itemId, unit, variant]);
    let series = groups.get(id);
    if (!series) {
      series = { key: { kitchen, itemId, unit, variant }, weeks: new Map() };
      groups.set(id, series);
    }
    const bucket = series.weeks.get(week) ?? { regular: 0, events: 0, short: 0 };
    if (event || kitchen === "events") {
      bucket.events += qty;
    } else {
      bucket.regular += qty;
      if (Number.isFinite(short)) bucket.short += Math.max(0, Math.min(short, qty));
    }
    series.weeks.set(week, bucket);
  }
  return groups.values();
}

function history(weeks: Series["weeks"], start: number, length: number, requireRecent = false) {
  let active = 0, qty = 0, short = 0;
  let last = -Infinity;
  for (let i = start; i < start + length; i++) {
    const bucket = weeks.get(i);
    if (!bucket?.regular) continue;
    active++;
    last = i;
    qty += bucket.regular;
    short += bucket.short;
  }
  // Include quiet weeks in the denominator. Multiple chefs on one delivery
  // week are additive but cannot establish a repeat pattern on their own.
  // Do not project crops that have dropped off the menu for three weeks.
  const current = !requireRecent || last >= start + length - 3;
  return { active, short, mean: active >= 2 && current ? qty / length : 0 };
}

function baseline(weeks: Series["weeks"], recent: number, target: number, cutoff: number) {
  // Five comparable weeks centred 52 weeks back, entirely before the forecast.
  const prior = target - 50 < cutoff ? history(weeks, target - 54, 5).mean : 0;
  const qty = prior && recent ? 0.75 * recent + 0.25 * prior : recent || prior;
  return { qty, seasonal: prior > 0 };
}

export function forecastDemand(lines: RequestLine[], today: string, weeks: number): Demand[] {
  const result: Demand[] = [];
  for (const series of groupRequests(lines, today)) {
    const recent = history(series.weeks, -8, 8, true);
    for (let week = 0; week < weeks; week++) {
      const { qty, seasonal } = baseline(series.weeks, recent.mean, week, 0);
      const { regular = 0, events = 0 } = series.weeks.get(week) ?? {};
      // Regular requests already placed are a floor. Events are always extra.
      const estimate = Math.max(regular, qty) + events;
      if (estimate > 0) {
        result.push({
          ...series.key, week, booked: regular + events, eventQty: events,
          estimate, historyWeeks: recent.active, short: recent.short, seasonal,
        });
      }
    }
  }
  return result;
}

/** Rolling one-week forecasts, without advance bookings. Score only series
 * with sufficient history, including predictions for weeks with no orders.
 * Average each unit's absolute percentage error by volume, then weight units
 * equally so large counts of individual pieces cannot drown out other units. */
export function backtest(lines: RequestLine[], today: string) {
  const units = new Map<string, { actual: number; error: number; samples: number }>();
  for (const { key, weeks } of groupRequests(lines, today)) {
    for (let week = -4; week < 0; week++) {
      const recent = history(weeks, week - 8, 8, true);
      const { qty } = baseline(weeks, recent.mean, week, week);
      if (!qty) continue;
      const actual = weeks.get(week)?.regular ?? 0;
      const score = units.get(key.unit) ?? { actual: 0, error: 0, samples: 0 };
      score.actual += actual;
      score.error += Math.abs(qty - actual);
      score.samples++;
      units.set(key.unit, score);
    }
  }
  const valid = [...units.values()].filter(score => score.actual > 0);
  const samples = valid.reduce((sum, score) => sum + score.samples, 0);
  const error = valid.reduce((sum, score) => sum + score.error / score.actual, 0);
  return { samples, errorPct: valid.length ? 100 * error / valid.length : null };
}
