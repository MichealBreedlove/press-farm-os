import { describe, expect, it } from "vitest";
import { toRequests, type Ordered } from "../src/lib/planning/requests";

const restaurants = ["press", "understudy", "press-bar", "events"].map(slug => ({ id: slug + "-id", slug }));
const items = [{ id: "basil", unit_type: " lg, sm" }, { id: "unknown", unit_type: null }];
const order = { delivery_date: "2026-12-21", event_date: null, restaurant_id: "press-id", status: "submitted" };
function row(id: string, changes: Partial<Ordered> = {}): Ordered {
  return {
    id, orders: order, availability_items: { item_id: "basil" },
    quantity_requested: 5, quantity_fulfilled: null, is_shorted: false, unit_type: null,
    size_label: null, color_key: null, variety_key: null, menu_section: null, ...changes,
  };
}

describe("chef requests for planning", () => {
  it("counts distinct additions once, preserving the requested amount across short picks and extras", () => {
    const { lines, skipped } = toRequests([
      row("a"), row("a"), row("b", { quantity_fulfilled: 3, is_shorted: true }),
      row("c", { orders: { ...order, status: "in_progress" }, is_shorted: true }),
      row("d", { orders: { ...order, status: "fulfilled" }, quantity_fulfilled: 7 }),
      row("e", { orders: { ...order, status: "draft" } }),
      row("f", { orders: { ...order, status: "cancelled" } }),
    ], restaurants, items, []);
    expect(skipped).toBe(0);
    expect(lines.map(line => [line.qty, line.short])).toEqual([[5, 0], [5, 2], [5, 5], [5, 0]]);
  });

  it("keeps the delivery date and owning kitchen for each kind of event", () => {
    const { lines } = toRequests([
      row("regular"), row("split", { menu_section: "events" }),
      row("linked", { orders: { ...order, restaurant_id: "understudy-id" } }),
      row("dated", { orders: { ...order, restaurant_id: "press-bar-id", event_date: "2027-01-02" } }),
      row("team", { orders: { ...order, restaurant_id: "events-id" } }),
    ], restaurants, items, [{ order_item_id: "linked" }, { order_item_id: null }]);
    expect(lines.every(line => line.day === order.delivery_date)).toBe(true);
    expect(lines.map(line => [line.kitchen, line.event])).toEqual([
      ["press", false], ["press", true], ["understudy", true], ["press-bar", true], ["events", true],
    ]);
  });

  it("separates packaging, size, color and variety while normalizing multi-select order", () => {
    const { lines } = toRequests([
      row("a"), row("b", { unit_type: " SM ", size_label: "baby", color_key: "red, green", variety_key: "Thai" }),
      row("c", { unit_type: "sm", size_label: "baby", color_key: "green,red", variety_key: "Thai" }),
      row("d", { color_key: "red" }), row("e", { variety_key: "red" }),
    ], restaurants, items, []);
    expect(lines[0]).toMatchObject({ itemId: "basil", unit: "lg", variant: "" });
    expect(lines[1]).toMatchObject({ unit: "sm", variant: "Size baby · Color green, red · Variety Thai" });
    expect(lines[2]).toEqual(lines[1]);
    expect(lines[3].variant).not.toBe(lines[4].variant);
  });

  it("counts unusable lines instead of inventing quantities, units or kitchen assignments", () => {
    const rows = [
      row("a", { availability_items: null }), row("b", { availability_items: { item_id: "outside" } }),
      row("c", { availability_items: { item_id: "unknown" } }),
      row("d", { orders: { ...order, restaurant_id: "outside" } }),
      row("e", { quantity_requested: 0 }), row("f", { quantity_requested: NaN }),
    ];
    expect(toRequests(rows, restaurants, items, [])).toEqual({ lines: [], skipped: rows.length });
  });
});
