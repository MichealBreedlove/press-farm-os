import { predictions, type PlanningData } from "@/lib/planning/plan";
import type { RequestLine } from "@/lib/planning/demand";
import type { Catalog } from "@/lib/planning/supply";
import { summarizeValue } from "@/lib/planning/finance";

export const today = "2026-12-21";
export const basil: Catalog = {
  id: "basil", name: "Basil", category: "herbs_leaves", unit_type: "sm,lg",
  seasonal_months: [], days_to_maturity: 21, days_to_maturity_baby: 16, sow_method: "direct_seed",
  indoor_start_weeks: null, harvest_window_days: 14, yield_per_row_ft: 2, yield_unit: "sm", is_archived: false,
};
export const kitchens = { press: "Press", "press-bar": "Press Bar", understudy: "Under-Study", events: "Events" };
export function example(): PlanningData {
  const lines: RequestLine[] = Object.keys(kitchens).map((kitchen,i) => ({
    day: "2026-12-23", kitchen, itemId: "basil", unit: "sm", variant: "",
    qty: i + 1, short: 0, event: kitchen === "events",
  }));
  lines.push({ ...lines[0], qty: 1, variant: "Color purple" }, { ...lines[1], unit: "lg", qty: 5 });
  for (const day of ["2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23"]) lines.push({ ...lines[0], day, qty: 8, short: 2 });
  return {
    today, kitchens, items: [basil], crops: [], ...predictions(lines,today), skipped: 0,
    weather: [{ town: "Yountville", days: [{ day: today, low: 34, high: 62, rain: 0, gust: 12 }] }],
    windows: [{ source: "Field", site: "farm", name: "Basil", itemId: "basil", start: today, end: "2026-12-27",
      ready: null, yields: { sm: 9 }, note: "Planted", check: null }],
    value: summarizeValue(today,
      [{ id: "d", delivery_date: "2026-12-17", total_value: 80, status: "finalized" }],
      [{ delivery_id: "d", item_id: "basil", quantity: 4, unit: "sm", line_total: 80, is_bonus: false }],
      [{ date: "2026-12-17", amount: 25, category: "seed" }]),
  };
}
