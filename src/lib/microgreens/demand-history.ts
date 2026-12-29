import { YIELD_UNITS, type YieldUnit } from "./types";

export type DeliverySample = {
  item_id: string; unit: string; quantity: number; is_bonus: boolean | null;
  deliveries: { restaurant_id: string; delivery_date: string; status: string } | null;
};

export type DemandSuggestion = {
  crop_id: string; restaurant_id: string; day_of_week: number;
  unit: YieldUnit; quantity: number; dates: number;
};

// Match only unambiguous catalog links. A delivery day can span several lines.
export function suggestTargets(
  crops: { id: string; item_id: string | null }[],
  samples: DeliverySample[],
): DemandSuggestion[] {
  const links = new Map<string, string | null>();
  for (const crop of crops) {
    if (crop.item_id) links.set(crop.item_id, links.has(crop.item_id) ? null : crop.id);
  }
  const groups = new Map<string, { target: DemandSuggestion; totals: Map<string, number> }>();
  for (const row of samples) {
    const crop_id = links.get(row.item_id);
    const delivery = row.deliveries;
    const unit = YIELD_UNITS.find(u => u === row.unit);
    const q = Number(row.quantity);
    if (!crop_id || !delivery?.restaurant_id || row.is_bonus || !unit || !Number.isFinite(q) || q <= 0 ||
        !["logged","finalized","closed"].includes(delivery.status)) continue;
    const { restaurant_id, delivery_date } = delivery;
    const weekday = new Date(delivery_date + "T00:00:00Z").getUTCDay();
    if (!Number.isFinite(weekday)) continue;
    const day_of_week = weekday <= 1 ? 1 : weekday <= 4 ? 4 : 6;
    const key = [crop_id, restaurant_id, day_of_week, unit].join("/");
    const group = groups.get(key) ?? {
      target: { crop_id, restaurant_id, day_of_week, unit, quantity: 0, dates: 0 },
      totals: new Map<string, number>(),
    };
    group.totals.set(delivery_date, (group.totals.get(delivery_date) ?? 0) + q);
    groups.set(key, group);
  }
  const suggestions: DemandSuggestion[] = [];
  for (const { target, totals } of groups.values()) {
    if (totals.size < 2) continue;
    const mean = Array.from(totals.values()).reduce((a,b) => a + b, 0) / totals.size;
    const quantity = Math.round(mean * 2) / 2;
    if (quantity > 0) suggestions.push({ ...target, dates: totals.size, quantity });
  }
  return suggestions;
}
