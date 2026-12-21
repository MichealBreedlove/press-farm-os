import type { RequestLine } from "./demand";

export type Ordered = {
  id: string;
  quantity_requested: number;
  quantity_fulfilled: number | null;
  is_shorted: boolean | null;
  unit_type: string | null;
  size_label: string | null;
  color_key: string | null;
  variety_key: string | null;
  menu_section: string | null;
  availability_items: { item_id: string } | null;
  orders: {
    delivery_date: string;
    status: string;
    restaurant_id: string;
    event_date: string | null;
  };
};

// Colors and varieties are multi-select. Changing their selection order
// should not split the same request into two forecast series.
function choices(value: string | null) {
  return [...new Set(value?.split(",").map(part => part.trim()).filter(Boolean))].sort().join(", ");
}

function variant(row: Ordered) {
  const size = row.size_label?.trim();
  const color = choices(row.color_key);
  const variety = choices(row.variety_key);
  return [
    size && "Size " + size,
    color && "Color " + color,
    variety && "Variety " + variety,
  ].filter(Boolean).join(" · ");
}

/** One row per persisted chef request. An accepted event request already
 * owns an order line, so its link is a classification, never extra volume. */
export function toRequests(
  rows: Ordered[],
  restaurants: { id: string; slug: string }[],
  items: { id: string; unit_type: string | null }[],
  accepted: { order_item_id: string | null }[],
): { lines: RequestLine[]; skipped: number } {
  const kitchens = new Map(restaurants.map(r => [r.id, r.slug]));
  const catalog = new Map(items.map(item => [item.id, item]));
  const events = new Set(accepted.map(request => request.order_item_id));
  const seen = new Set<string>();
  const lines: RequestLine[] = [];
  let skipped = 0;
  for (const row of rows) {
    const order = row.orders;
    if (!["submitted", "in_progress", "fulfilled"].includes(order.status) || seen.has(row.id)) continue;
    const kitchen = kitchens.get(order.restaurant_id);
    const item = row.availability_items && catalog.get(row.availability_items.item_id);
    const unit = (row.unit_type?.trim() || item?.unit_type?.split(",").map(u => u.trim()).find(Boolean))?.toLowerCase();
    const qty = Number(row.quantity_requested);
    if (!item || !kitchen || !unit || !Number.isFinite(qty) || qty <= 0 || !order.delivery_date) {
      skipped++;
      continue;
    }
    seen.add(row.id);
    // A picked line can have no fulfilled amount. Only an explicit shortage
    // records missed demand. Extra deliveries never reduce the original request.
    const filled = Number(row.quantity_fulfilled ?? 0);
    const short = row.is_shorted && Number.isFinite(filled) ? Math.max(0, qty - Math.max(0, filled)) : 0;
    lines.push({
      day: order.delivery_date, kitchen, itemId: item.id, unit, variant: variant(row), qty, short,
      event: kitchen === "events" || !!order.event_date || row.menu_section === "events" || events.has(row.id),
    });
  }
  return { lines, skipped };
}
