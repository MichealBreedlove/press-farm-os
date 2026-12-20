import { expect, it } from "vitest";
import { aggregateItemPerformance } from "@/lib/reports/item-performance";

const line = (delivery_id: string, quantity: number, price: number, crop = "kale") => ({
  delivery_id, quantity, unit: "lg", unit_price: price, line_total: quantity * price,
  items: { id: crop, name: crop, unit_type: "lg", is_archived: false },
  deliveries: { delivery_date: "2026-12-21" },
});

it.each([0, 1.5, 2])("counts the same crop once per delivery with an extra at %s", price => {
  const rows = aggregateItemPerformance([line("A", 8, 2), line("A", 8, price)]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    deliveryCount: 1, totalQuantity: 16, averagePerDelivery: 16, totalRevenue: 16 + 8 * price,
  });
});

it("separates kitchens on the same date and counts each crop independently across nonadjacent lines", () => {
  const rows = aggregateItemPerformance([
    line("A", 8, 2), line("B", 5, 2), line("A", 1, 3, "peas"), line("A", 3, 1.5),
  ]);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ itemId: "kale", deliveryCount: 2, totalQuantity: 16, averagePerDelivery: 8, totalRevenue: 30.5 });
  expect(rows[1]).toMatchObject({ itemId: "peas", deliveryCount: 1, totalQuantity: 1, averagePerDelivery: 1, totalRevenue: 3 });
});

it("includes a free-only delivery and uses the latest delivery date regardless of row order", () => {
  const free = { ...line("C", 1.5, 2), line_total: 0, deliveries: { delivery_date: "2026-12-23" } };
  const paid = { ...line("A", 2.5, 2), line_total: null };
  expect(aggregateItemPerformance([free, paid])[0]).toMatchObject({
    deliveryCount: 2, totalQuantity: 4, averagePerDelivery: 2, totalRevenue: 5, lastDeliveryDate: "2026-12-23",
  });
  expect(aggregateItemPerformance([])).toEqual([]);
});
