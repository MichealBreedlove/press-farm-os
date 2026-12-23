import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReceiverDaily from "@/emails/receiver-daily";
import { aggregateHarvest } from "@/lib/harvest";
import { planDeliveryRows } from "@/lib/materialize-deliveries";
import { buildReceiverBlocks, statusCountsFromBlocks } from "@/lib/receiver-notify";
import { summarizeValue } from "@/lib/planning/finance";

// The receiver email reads the result of the actual delivery planner. Only
// database reads and the sender are replaced. Never initialize either client.
const fixture = vi.hoisted(() => ({ tables: new Map<string, unknown[]>(), send: vi.fn() }));
vi.mock("@/lib/resend/client", () => ({ safeResendSend: fixture.send }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      const rows = fixture.tables.get(table);
      if (!rows) throw new Error("Unexpected read " + table);
      return {
        select() { return this; },
        not() { return this; },
        order() { return { data: rows }; },
        eq() { return { data: rows }; },
      };
    },
  }),
}));

it("reconciles two kitchen portions, a short and an extra through the harvest sheet, receiver email and value report", async () => {
  const date = "2026-12-21";
  const press = { id: "p", name: "PRESS" };
  const under = { id: "u", name: "Understudy" };
  const basil = { id: "basil", name: "Basil", category: "herbs_leaves", unit_type: "bu", default_price: 7 };
  const mint = { ...basil, id: "mint", name: "Mint" };
  const line = (id: string, qty: number, actual: number | null = null) => ({
    id, quantity_requested: qty, quantity_fulfilled: actual, is_shorted: actual !== null,
    unit_type: "bu", picked_at: actual === null ? date : null, unit_price_at_order: 3,
    availability_item: { item: basil }, availability_items: { item_id: basil.id, items: basil },
  });
  const orders = [
    { id: "o1", status: "submitted", restaurant: press, restaurant_id: press.id, order_items: [line("a", 4), line("b", 2)] },
    { id: "o2", status: "submitted", restaurant: under, restaurant_id: under.id, order_items: [line("c", 7, 3)] },
  ];
  const sheet = aggregateHarvest(orders);
  expect(sheet).toMatchObject({ totalLines: 3, resolvedLines: 3, itemCount: 1 });
  const crop = sheet.categories[0].rows[0];
  expect(crop).toMatchObject({ total: 9, qtyByRestaurant: { p: 6, u: 3 } });

  const plan = planDeliveryRows({ date, orders, existingDeliveries: [], existingDeliveryItems: [] });
  expect(plan.rowsToInsert).toHaveLength(2);
  const deliveries = plan.deliveriesToCreate.map(d => {
    const id = "d-" + d.restaurant_id;
    const packed = plan.rowsToInsert.filter(r => r.restaurant_id === d.restaurant_id).map(r => ({
      ...r, id: id + "-basil", delivery_id: id, items: basil, is_bonus: false, line_total: r.quantity * r.unit_price,
    }));
    expect(packed[0].quantity).toBe(crop.qtyByRestaurant[d.restaurant_id]);
    const extras = d.restaurant_id === press.id ? [{ id: "extra", delivery_id: id, item_id: mint.id,
      items: mint, quantity: 2, unit: "bu", line_total: 4, is_bonus: true }] : [];
    const delivery_items = [...packed, ...extras];
    return { ...d, id, delivery_items, total_value: delivery_items.reduce((n, row) => n + row.line_total, 0) };
  });
  fixture.tables.set("restaurants", [press, under]);
  fixture.tables.set("orders", orders);
  fixture.tables.set("deliveries", deliveries);
  const blocks = await buildReceiverBlocks(date);
  expect(statusCountsFromBlocks(blocks)).toEqual({ ready: 2, short: 1, pending: 0, extra: 1 });
  const totalReceived = blocks.flatMap(b => b.lines).reduce((n, row) => n + row.delivered, 0);
  expect(totalReceived).toBe(crop.total + 2);
  const html = renderToStaticMarkup(createElement(ReceiverDaily, { receiverName: "Sample", deliveryDate: date, restaurants: blocks }));
  expect(html).toContain("3 of 7 BU");
  expect(html).toContain("2 BU");
  expect(html).toContain("not on order");
  expect(fixture.send).not.toHaveBeenCalled();

  const report = summarizeValue("2026-12-22", deliveries, deliveries.flatMap(d => d.delivery_items), []);
  expect(report.current.delivered).toBe(31);
  expect(report.crops).toMatchObject([
    { itemId: basil.id, quantities: [["bu", crop.total]], value: 27 },
    { itemId: mint.id, quantities: [["bu", 2]], value: 4 },
  ]);
});
