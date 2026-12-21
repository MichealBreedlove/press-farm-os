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
  let highest = 0, second = 0;
  let last = -Infinity;
  for (let i = start; i < start + length; i++) {
    const bucket = weeks.get(i);
    if (!bucket?.regular) continue;
    active++;
    last = i;
    qty += bucket.regular;
    if (bucket.regular >= highest) { second = highest; highest = bucket.regular; }
    else if (bucket.regular > second) second = bucket.regular;
    short += bucket.short;
  }
  // Include quiet weeks in the denominator. Multiple chefs on one delivery
  // week are additive but cannot establish a repeat pattern on their own.
  // Do not project crops that have dropped off the menu for three weeks.
  const current = !requireRecent || last >= start + length - 3;
  const eligible = active >= 2 && current;
  return {
    active, short, last, mean: eligible ? qty / length : 0,
    // A single banquet-sized order cannot set an entire season's weekly target.
    // Replace only the largest weekly total by the next largest. Quiet weeks stay in.
    capped: eligible ? (qty - highest + second) / length : 0,
  };
}

function baseline(weeks: Series["weeks"], recent: number, target: number, cutoff: number) {
  // Five comparable weeks centred 52 weeks back, entirely before the forecast.
  const prior = target - 50 < cutoff ? history(weeks, target - 54, 5).mean : 0;
  const qty = prior && recent ? 0.75 * recent + 0.25 * prior : recent || prior;
  return { qty, seasonal: prior > 0 };
}

// Keep the Phase 4 reference model and its original score for comparisons.
export function forecastDemand(lines: RequestLine[], today: string, weeks: number): Demand[] {
  return project([...groupRequests(lines, today)], weeks, false).forecast;
}

function outlook(series: Series, recent: ReturnType<typeof history>, week: number, cutoff: number) {
  const reference = baseline(series.weeks, recent.mean, week, cutoff);
  const seasonal = reference.seasonal;
  // Regular business must be recent. An old season cannot by itself predict
  // a current menu. Long-range demand also needs corresponding seasonal evidence.
  const eligible = recent.last >= cutoff - 2 && recent.active >= (seasonal ? 2 : 4)
    && (week - cutoff < 4 || seasonal);
  const prior = seasonal ? history(series.weeks, week - 54, 5).capped : 0;
  const adjusted = eligible ? (prior ? 0.75 * recent.capped + 0.25 * prior : recent.capped) : 0;
  return { adjusted, reference: reference.qty, seasonal };
}

function project(groups: Series[], weeks: number, conservative: boolean) {
  const result: Demand[] = [];
  const withheld = Array.from({ length: weeks }, () => 0);
  for (const series of groups) {
    const recent = history(series.weeks, -8, 8, true);
    for (let week = 0; week < weeks; week++) {
      const { reference, adjusted, seasonal } = outlook(series, recent, week, 0);
      const qty = conservative ? adjusted : reference;
      const { regular = 0, events = 0 } = series.weeks.get(week) ?? {};
      if (conservative && !adjusted && reference > regular) withheld[week]++;
      // Regular requests already placed are a floor. Events are always extra.
      const estimate = Math.max(regular, qty) + events;
      if (estimate > 0) {
        result.push({
          ...series.key, week, booked: regular + events, eventQty: events,
          estimate, historyWeeks: recent.active, short: recent.short, seasonal: seasonal && qty > 0,
        });
      }
    }
  }
  return { forecast: result, withheld };
}

/** Original Phase 4 metric. Rolling one-week forecasts, without advance bookings. Score only series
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

/** Same four holdouts, pack units and series-weeks for both methods. A week with
 * a request but no prediction is a full miss. A quiet week with a prediction
 * counts its entire error. Never reward a model for withholding a prediction.
 * Units with zero actual demand have no percentage denominator, so show their
 * false alarms separately. This is a next-week check, not a 12-week guarantee.
 */
export function planDemand(lines: RequestLine[], today: string, weeks: number) {
  const series = [...groupRequests(lines,today)];
  const { forecast, withheld } = project(series, weeks, true);
  const totals = new Map<string, { actual: number; current: number; baseline: number; issued: number; previous: number }>();
  let samples = 0, requested = 0, predicted = 0, matched = 0;
  for (const group of series) {
    for (let w = -4; w < 0; w++) {
      const recent = history(group.weeks, w - 8, 8, true);
      const { adjusted, reference } = outlook(group, recent, w, w);
      const actual = group.weeks.get(w)?.regular ?? 0;
      if (!actual && !reference && !adjusted) continue;
      const unit = group.key.unit;
      const stats = totals.get(unit) ?? { actual: 0, current: 0, baseline: 0, issued: 0, previous: 0 };
      stats.actual += actual;
      stats.current += Math.abs(adjusted - actual);
      stats.baseline += Math.abs(reference - actual);
      stats.issued += Number(adjusted > 0);
      stats.previous += Number(reference > 0);
      totals.set(unit, stats);
      samples++;
      requested += Number(actual > 0);
      predicted += Number(adjusted > 0);
      matched += Number(actual > 0 && adjusted > 0);
    }
  }
  const valid = [...totals.values()].filter(s => s.actual > 0);
  const percent = (model: "current" | "baseline") => valid.length
    ? valid.reduce((sum, s) => sum + s[model] / s.actual, 0) * 100 / valid.length : null;
  const silentUnits = [...totals.values()].filter(s => !s.actual);
  return { forecast, score: {
    errorPct: percent("current"), baselinePct: percent("baseline"), samples, predicted, requested, matched,
    silentUnits: silentUnits.length,
    silentPredictions: silentUnits.reduce((sum, s) => sum + s.issued, 0),
    silentBaseline: silentUnits.reduce((sum, s) => sum + s.previous, 0),
    withheld,
  } };
}
