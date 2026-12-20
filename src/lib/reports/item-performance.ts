interface PerformanceLine {
  delivery_id: string;
  quantity: number;
  unit: string | null;
  unit_price: number | null;
  line_total: number | null;
  items: { id: string; name: string; unit_type: string | null; is_archived: boolean } | null;
  deliveries: { delivery_date: string } | null;
}

interface ItemStat {
  itemId: string;
  itemName: string;
  totalRevenue: number;
  totalQuantity: number;
  unit: string;
  deliveryCount: number;
  lastDeliveryDate: string;
  averagePerDelivery: number;
}

// An ordered line, extra, and second size all contribute value and quantity.
// Count the delivery once per crop. Two kitchens can share a delivery date.
export function aggregateItemPerformance(lines: readonly PerformanceLine[]): ItemStat[] {
  const stats = new Map<string, ItemStat>();
  const seen = new Map<string, Set<string>>();
  for (const line of lines) {
    const item = line.items;
    if (!item || item.is_archived) continue;
    const stat = stats.get(item.id) ?? {
      itemId: item.id,
      itemName: item.name,
      unit: line.unit ?? item.unit_type ?? "",
      totalRevenue: 0,
      totalQuantity: 0,
      deliveryCount: 0,
      lastDeliveryDate: "",
      averagePerDelivery: 0,
    };
    const ids = seen.get(item.id) ?? new Set<string>();
    ids.add(line.delivery_id);
    seen.set(item.id, ids);
    stat.deliveryCount = ids.size;
    stat.totalRevenue += line.line_total ?? line.quantity * (line.unit_price ?? 0);
    stat.totalQuantity += line.quantity;
    const date = line.deliveries?.delivery_date ?? "";
    if (date > stat.lastDeliveryDate) stat.lastDeliveryDate = date;
    stats.set(item.id, stat);
  }
  for (const stat of stats.values()) {
    stat.averagePerDelivery = stat.totalQuantity / stat.deliveryCount;
  }
  return [...stats.values()];
}
