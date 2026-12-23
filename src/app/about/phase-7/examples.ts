import { predictions, type PlanningData } from "@/lib/planning/plan";
import { summarizeValue } from "@/lib/planning/finance";
import type { RequestLine } from "@/lib/planning/demand";
import type { ProduceData } from "@/lib/produce";

const today = "2026-12-21";
const itemId = "00000000-0000-4000-8000-000000000014";

// The current shortfall needs a kitchen conversation. A second order three
// weeks out can be covered by a new sowing using the same measured row.
export function samplePlan(): PlanningData {
  const lines: RequestLine[] = [];
  for (const day of ["2026-12-23", "2027-01-13", "2026-12-16", "2026-12-09", "2026-12-02", "2026-11-25"]) {
    const base = { day, itemId, unit: "bu", variant: "", short: 0, event: false };
    lines.push({ ...base, kitchen: "press", qty: 10 }, { ...base, kitchen: "understudy", qty: 8 });
  }
  return {
    demo: true, today, kitchens: { press: "PRESS", understudy: "Understudy" }, skipped: 0, crops: [],
    items: [{ id: itemId, name: "Basil", category: "herbs_leaves", unit_type: "bu",
      seasonal_months: [], days_to_maturity: 21, days_to_maturity_baby: null,
      sow_method: "direct_seed", indoor_start_weeks: null, harvest_window_days: 7,
      yield_per_row_ft: 1, yield_unit: "bu", is_archived: false }],
    ...predictions(lines, today),
    windows: [[today, "2026-12-23"], ["2027-01-11", "2027-01-13"]].map(([start, end]) => ({
      source: "Field", site: "farm", name: "Basil", itemId, start, end,
      ready: null, yields: { bu: 12 }, note: "Sample planting", check: null,
    })),
    weather: [{ town: "Yountville", days: [
      { day: today, low: 35, high: 57, rain: 0, gust: 8 },
      { day: "2026-12-22", low: 39, high: 62, rain: 0, gust: 12 },
      { day: "2026-12-23", low: 42, high: 63, rain: 0, gust: 15 },
    ] }],
    succession: { rows: [
      { label: "Q1 · Row 14", feet: 25, holds: [] },
      { label: "Q1 · Row 15", feet: 25, holds: [{ from: today, through: "2027-02-15", feet: 23 }] },
    ], unresolved: 0, yields: [] },
    value: summarizeValue(today,
      [{ id: "last", delivery_date: "2026-12-16", total_value: 72, status: "finalized" }],
      [{ delivery_id: "last", item_id: itemId, quantity: 18, unit: "bu", line_total: 72, is_bonus: false }],
      [{ date: "2026-12-15", amount: 20, category: "seed" }]),
  };
}

export function sampleStock(): ProduceData {
  return {
    today, since: "2026-12-15", movements: [], balances: [],
    crops: [{ id: itemId, name: "Basil", unit_type: "bu", yield_unit: "bu", is_archived: false },
      { id: "00000000-0000-4000-8000-000000000015", name: "Radish", unit_type: "bu, lbs", yield_unit: "lbs", is_archived: false }],
    harvested: [{ item_id: itemId, unit: "bu", quantity: 22 }],
    delivered: [{ item_id: itemId, unit: "bu", quantity: 18 }],
  };
}
