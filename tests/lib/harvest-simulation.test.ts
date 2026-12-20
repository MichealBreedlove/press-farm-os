import { describe, expect, it } from "vitest";
import { makeDemoOrders } from "@/app/about/harvest-simulation/fixture";
import { aggregateHarvest } from "@/lib/harvest";

describe("four department harvest stress test", () => {
  it("keeps four departmental orders and combines all allocations correctly", () => {
    const orders = makeDemoOrders();
    const agg = aggregateHarvest(orders);
    expect(agg.submittedOrderCount).toBe(4);
    expect(agg.itemCount).toBe(42);
    expect(orders.every(o => (o.order_items?.length ?? 0) >= 30)).toBe(true);
    expect(agg.totalLines).toBe(orders.reduce((sum, order) => sum + (order.order_items?.length ?? 0), 0));
    for (const row of agg.categories.flatMap(category => category.rows)) {
      expect(row.total).toBe(Object.values(row.qtyByRestaurant).reduce((sum, qty) => sum + qty, 0));
    }
    const mint = agg.categories.flatMap(c => c.rows).find(r => r.itemId === "demo-mint" && r.unit === "lg" && r.varietyKey === "Chocolate");
    expect(mint?.total).toBe(42);
    expect(mint?.qtyByRestaurant).toEqual({ "demo-press": 8, "demo-understudy": 6, "demo-bar": 16, "demo-events": 12 });
    expect(mint?.lineIds).toHaveLength(4);
    console.info(JSON.stringify({ departments: orders.map(o => [o.restaurant?.name, o.order_items?.length]), totalLines: agg.totalLines, harvestTasks: agg.itemCount }));
  });
  it("returns a fresh simulated order set without persisting changes", () => {
    const orders = makeDemoOrders();
    orders[0].order_items![0].picked_at = "2026-12-20T20:00:00Z";
    expect(aggregateHarvest(orders).resolvedLines).toBe(1);
    expect(aggregateHarvest(makeDemoOrders()).resolvedLines).toBe(0);
  });
});
