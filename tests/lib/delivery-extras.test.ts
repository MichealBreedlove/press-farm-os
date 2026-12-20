import { describe, expect, it } from "vitest";
import {
  planDeliveryRows,
  type ExistingDelivery,
  type ExistingDeliveryItem,
  type MaterializeOrderLine,
  type PlanDeliveryRowsInput,
} from "@/lib/materialize-deliveries";
import { buildReceiverLines } from "@/lib/receiver-lines";

// Fictional prices and rows. An order holds its original price even if the
// catalog or the price on a separately added extra is different.
const crop = { id: "kale", name: "Kale Mix", unit_type: "lg", default_price: 9 };
const delivery: ExistingDelivery = { id: "d1", restaurant_id: "kitchen-a", status: "logged" };
type Logged = ExistingDeliveryItem & { id: string; quantity: number; unit_price: number };

function orderLine(over: Partial<MaterializeOrderLine> = {}): MaterializeOrderLine {
  return {
    id: "line-a", availability_item: { item: crop }, quantity_requested: 8,
    quantity_fulfilled: null, picked_at: "2026-12-21T14:00:00Z",
    unit_type: "lg", size_label: null, unit_price_at_order: 2, ...over,
  };
}

function extra(over: Partial<Logged> = {}): Logged {
  return {
    id: "extra-a", delivery_id: delivery.id, item_id: crop.id, unit: "lg",
    size_label: null, quantity: 3, unit_price: 1.5,
    is_bonus: true, added_as_extra: true, ...over,
  };
}

function input(lines: MaterializeOrderLine[], existing: ExistingDeliveryItem[]): PlanDeliveryRowsInput {
  return {
    date: "2026-12-21",
    orders: [{ id: "order-a", restaurant_id: delivery.restaurant_id, status: "in_progress", order_items: lines }],
    existingDeliveries: [delivery],
    existingDeliveryItems: existing,
  };
}

// Replay one kitchen's close-out in memory. Project the two report aggregates
// from the stored rows using two-decimal quantity and price, rounding each
// generated line_total to cents before summing, as in migrations 005 and 065.
function close(lines: MaterializeOrderLine[], existing: Logged[]) {
  const plan = planDeliveryRows(input(lines, existing));
  expect(plan.deliveriesToCreate).toEqual([]);
  const stored: Logged[] = [
    ...existing,
    ...plan.rowsToInsert.map((row, i) => ({
      ...row, id: "regular-" + i, delivery_id: row.delivery_id!,
      is_bonus: false, added_as_extra: false,
    })),
  ];
  const cents = stored.reduce((sum, row) => {
    const hundredths = Math.round(row.quantity * 100);
    return sum + Math.round(hundredths * Math.round(row.unit_price * 100) / 100);
  }, 0);
  const quantity = stored.reduce((sum, row) => sum + Math.round(row.quantity * 100), 0) / 100;
  const received = buildReceiverLines(
    lines.map((line) => ({
      ...line, availability_items: { items: crop },
      quantity_requested: line.quantity_requested!, quantity_fulfilled: line.quantity_fulfilled ?? null,
      is_shorted: line.is_shorted ?? false,
    })),
    stored.map((row) => ({ ...row, items: crop })),
  );
  expect(received.reduce((sum, line) => sum + Math.round(line.delivered * 100), 0)).toBe(Math.round(quantity * 100));
  const retry = planDeliveryRows(input(lines, stored));
  expect(retry.rowsToInsert).toEqual([]);
  expect(retry.deliveriesToCreate).toEqual([]);
  return { inserted: plan.rowsToInsert, report: { quantity, cents }, received };
}

describe("same-crop extras and the delivery log", () => {
  it("logs a picked order once when a priced extra arrived first", () => {
    const result = close([orderLine()], [extra()]);
    expect(result.inserted).toMatchObject([{ delivery_id: "d1", quantity: 8, unit_price: 2 }]);
    expect(result.report).toEqual({ quantity: 11, cents: 2050 });
    expect(result.received).toMatchObject([{ ordered: 8, delivered: 11, dbId: "line-a" }]);
  });

  it("counts a genuine eight extra without charging for a zero-price addition", () => {
    const result = close([orderLine()], [extra({ quantity: 8, unit_price: 0 })]);
    expect(result.report).toEqual({ quantity: 16, cents: 1600 });
    expect(result.received).toMatchObject([{ ordered: 8, delivered: 16 }]);
  });

  it("keeps separate prices for multiple fractional additions", () => {
    const result = close(
      [orderLine({ unit_type: "lbs", quantity_requested: "0.20", unit_price_at_order: "2.25" })],
      [extra({ unit: "lbs", quantity: 0.1, unit_price: 1.2 }), extra({ id: "extra-b", unit: "lbs", quantity: 0.25, unit_price: 1.5 })],
    );
    expect(result.report).toEqual({ quantity: 0.55, cents: 95 });
    expect(result.received).toMatchObject([{ delivered: 0.55 }]);
  });

  it("values only the fulfilled portion of a short order, plus its extra", () => {
    const partial = close([orderLine({ is_shorted: true, quantity_fulfilled: 5 })], [extra()]);
    expect(partial.inserted).toMatchObject([{ quantity: 5 }]);
    expect(partial.report).toEqual({ quantity: 8, cents: 1450 });
    const none = close([orderLine({ is_shorted: true, quantity_fulfilled: 0 })], [extra()]);
    expect(none.inserted).toEqual([]);
    expect(none.report).toEqual({ quantity: 3, cents: 450 });
    expect(none.received).toMatchObject([{ delivered: 3, status: "short" }]);
  });

  it("lets sized and unsized extras coexist with two individually priced sizes", () => {
    const result = close([
      orderLine({ size_label: "Large" }),
      orderLine({ id: "line-b", quantity_requested: 2, size_label: "Small", unit_price_at_order: 1 }),
    ], [extra(), extra({ id: "extra-b", size_label: "Small", quantity: 1, unit_price: 0.75 })]);
    expect(result.inserted).toMatchObject([{ size_label: "Large", quantity: 8 }, { size_label: "Small", quantity: 2 }]);
    expect(result.report).toEqual({ quantity: 14, cents: 2325 });
  });

  it("preserves the accepted base when another extra is added after logging", () => {
    const corrected = extra({ id: "manual", quantity: 6, unit_price: 1, is_bonus: false, added_as_extra: false });
    const result = close([orderLine()], [corrected, extra()]);
    expect(result.inserted).toEqual([]);
    expect(result.report).toEqual({ quantity: 9, cents: 1050 });
  });

  it("does not infer a separate extra from a manual bonus, old row or inconsistent flags", () => {
    const legacy = { delivery_id: delivery.id, item_id: crop.id, unit: "lg", size_label: null };
    for (const row of [
      legacy, { ...legacy, is_bonus: true }, extra({ added_as_extra: null }),
      extra({ added_as_extra: false }), extra({ is_bonus: false }), extra({ is_bonus: null }),
    ]) {
      for (const size_label of [null, "Large"]) {
        expect(planDeliveryRows(input([orderLine({ size_label })], [row])).rowsToInsert).toEqual([]);
      }
    }
  });

  it("keeps another kitchen's existing line and only inserts for the missing kitchen", () => {
    const data = input([orderLine()], [extra(), extra({ id: "manual", delivery_id: "d2", is_bonus: false, added_as_extra: false })]);
    data.existingDeliveries.push({ ...delivery, id: "d2", restaurant_id: "kitchen-b" });
    data.orders.push({ id: "order-b", restaurant_id: "kitchen-b", status: "fulfilled", order_items: [orderLine({ id: "line-b" })] });
    expect(planDeliveryRows(data).rowsToInsert).toMatchObject([{ delivery_id: "d1", restaurant_id: "kitchen-a", quantity: 8 }]);
  });

  it("waits for a pick or explicit fulfillment and respects both ways of locking a delivery", () => {
    const data = input([orderLine({ picked_at: null })], [extra()]);
    expect(planDeliveryRows(data).rowsToInsert).toEqual([]);
    data.assumeFulfilledOrderIds = ["order-a"];
    expect(planDeliveryRows(data).rowsToInsert).toMatchObject([{ quantity: 8 }]);
    for (const locked of [
      { ...delivery, status: "finalized" },
      { ...delivery, closed_at: "2026-12-21T21:00:00Z" },
    ]) {
      const plan = planDeliveryRows({ ...data, existingDeliveries: [locked] });
      expect(plan.rowsToInsert).toEqual([]);
      expect(plan.deliveriesToCreate).toEqual([]);
    }
  });
});
