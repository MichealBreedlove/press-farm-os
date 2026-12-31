import { describe, expect, it } from "vitest";
import { buildReceiverLines, buildKitchenReceiving, receivingDifference, receivingProgress } from "@/lib/receiver-lines";

type Order = Parameters<typeof buildReceiverLines>[0][number];
type Delivery = Parameters<typeof buildReceiverLines>[1][number];
const kale = { id: "k", name: "Kale Mix", unit_type: "lg,sm" };
const order = (fields: Partial<Order> = {}): Order => ({
  id: "order-1", availability_items: { items: kale }, unit_type: "LG", size_label: "Large",
  quantity_requested: 8, quantity_fulfilled: 8, ...fields,
});
const delivery = (quantity: number, fields: Partial<Delivery> = {}): Delivery => ({
  id: "delivery-1", items: kale, unit: "lg", size_label: "Large", quantity, ...fields,
});

describe("receiver quantities", () => {
  it("uses the delivery once and keeps extras separate from the ordered crop", () => {
    const lines = buildReceiverLines([order({ received_at: "2026-01-01T12:00:00Z" })], [
      delivery(8),
      delivery(4, { id: "p", items: { id: "peas", name: "Pea Tendrils" } }),
      delivery(3, { id: "f", items: { id: "fava", name: "Fava Tips" } }),
    ]);
    expect(lines).toMatchObject([
      { ordered: 8, delivered: 8, status: "ready", kind: "order_item", dbId: "order-1", receivedAt: "2026-01-01T12:00:00Z" },
      { ordered: 0, delivered: 4, status: "extra", kind: "delivery_item", dbId: "p" },
      { ordered: 0, delivered: 3, status: "extra", kind: "delivery_item", dbId: "f" },
    ]);
  });

  it("does not cap a genuine over-delivery at the order quantity", () => {
    const [line] = buildReceiverLines([order()], [delivery(16)]);
    expect(line).toMatchObject({ ordered: 8, delivered: 16, status: "ready" });
  });

  it("sums split log entries and bonuses once, regardless of input order", () => {
    const rows = [delivery(2), delivery(6), delivery(3, { is_bonus: true, id: "50464558-abcd-8123-a456-789abcdef012", size_label: null })];
    for (const input of [rows, [...rows].reverse()]) {
      expect(buildReceiverLines([order()], input)).toMatchObject([{ delivered: 11 }]);
    }
  });

  it("keeps the fulfilled or picked base if an explicit bonus is the only logged row", () => {
    const bonus = delivery(8, { is_bonus: true, id: "50464558-abcd-8123-a456-789abcdef012", size_label: null });
    const picked = order({ picked_at: "2026-01-01T12:00:00Z", quantity_fulfilled: null });
    for (const item of [order(), picked]) {
      expect(buildReceiverLines([item], [bonus])).toMatchObject([{ delivered: 16 }]);
    }
  });

  it("does not infer a full order from a bonus before picking", () => {
    const lines = buildReceiverLines([order({ quantity_fulfilled: null })], [delivery(2, { is_bonus: true, id: "50464558-abcd-8123-a456-789abcdef012" })]);
    expect(lines).toMatchObject([{ delivered: 2, status: "short" }]);
  });

  it("keeps shorted quantities and reasons without doubling them into a ready order", () => {
    const short = order({ is_shorted: true, shortage_reason: "Weather", quantity_fulfilled: 5 });
    expect(buildReceiverLines([short], [delivery(5)])).toMatchObject([
      { status: "short", shortageReason: "Weather", delivered: 5 },
    ]);
    expect(buildReceiverLines([short], [delivery(5), delivery(3, { is_bonus: true, id: "50464558-abcd-8123-a456-789abcdef012" })]))
      .toMatchObject([{ status: "ready", shortageReason: null, delivered: 8 }]);
  });

  it("takes a logged correction, even zero, over a larger fulfillment value", () => {
    for (const qty of [0, 3.5]) {
      expect(buildReceiverLines([order()], [delivery(qty)])).toMatchObject([{ delivered: qty, status: "short" }]);
    }
  });

  it("falls back to fulfillment without a log and keeps unresolved orders pending", () => {
    expect(buildReceiverLines([order()], [])).toMatchObject([{ delivered: 8, status: "ready" }]);
    expect(buildReceiverLines([order({ quantity_fulfilled: null })], []))
      .toMatchObject([{ delivered: 0, status: "pending" }]);
    expect(buildReceiverLines([order({ quantity_fulfilled: 0, is_shorted: true })], []))
      .toMatchObject([{ delivered: 0, status: "short" }]);
  });

  it("leaves unmatched sizes intact and keeps different units in separate rows", () => {
    const small = order({ id: "s", size_label: "Small", quantity_requested: 2, quantity_fulfilled: 2 });
    const lines = buildReceiverLines([order(), small], [
      delivery(6, { size_label: " LARGE " }), delivery(1, { unit: "sm", id: "a" }), delivery(2, { unit: "SM", id: "b" }),
    ]);
    expect(lines).toMatchObject([
      { unit: "LG", sizeLabel: "Large", delivered: 6, status: "short" },
      { unit: "LG", sizeLabel: "Small", delivered: 2, status: "ready" },
      { unit: "SM", delivered: 1, status: "extra", dbId: "a" },
      { unit: "SM", delivered: 2, status: "extra", dbId: "b" },
    ]);
  });

  it("allocates legacy size-less delivery totals once across the ordered sizes", () => {
    const small = order({ id: "s", size_label: "Small", quantity_requested: 2, quantity_fulfilled: 2 });
    const lines = buildReceiverLines([small, order()], [delivery(9, { size_label: null })]);
    expect(lines).toMatchObject([{ delivered: 1, status: "short" }, { delivered: 8, status: "ready" }]);
  });

  it("credits exact sizes first, then any size-less quantity, without losing surplus", () => {
    const small = order({ id: "s", size_label: "Small", quantity_requested: 2, quantity_fulfilled: 2 });
    const lines = buildReceiverLines([order(), small], [
      delivery(3, { size_label: null }), delivery(8), delivery(2, { size_label: "Small", is_bonus: true, id: "50464558-abcd-8123-a456-789abcdef012" }),
    ]);
    expect(lines.map((line) => line.delivered)).toEqual([9, 4]);
  });

  it("keeps separate color and variety check-offs when a size was logged in aggregate", () => {
    const red = order({ color_key: "red", quantity_requested: 3, quantity_fulfilled: 3 });
    const green = order({ id: "green-line", color_key: "green", variety_key: "v", quantity_requested: 5, quantity_fulfilled: 5 });
    expect(buildReceiverLines([red, green], [delivery(8)])).toMatchObject([
      { dbId: "order-1", delivered: 3, colorKey: "red" },
      { dbId: "green-line", delivered: 5, colorKey: "green", varietyKey: "v" },
    ]);
  });

  it("keeps a shorted color at zero when the other color accounts for the whole delivery", () => {
    const red = order({ color_key: "red", quantity_fulfilled: 0, is_shorted: true });
    const green = order({
      id: "green", color_key: "green", quantity_requested: 5,
      quantity_fulfilled: null, picked_at: "2026-01-01T12:00:00Z",
    });
    for (const size_label of ["Large", null]) {
      expect(buildReceiverLines([red, green], [delivery(5, { size_label })])).toMatchObject([
        { colorKey: "red", delivered: 0, status: "short" },
        { colorKey: "green", delivered: 5, status: "ready" },
      ]);
    }
  });

  it("preserves decimal quantities across pooled sizes and split deliveries", () => {
    const small = order({ id: "small", size_label: "Small", quantity_requested: "0.10", quantity_fulfilled: null });
    const large = order({ quantity_requested: "0.20", quantity_fulfilled: null });
    const lines = buildReceiverLines([large, small], [delivery(0.3, { size_label: null })]);
    expect(lines).toMatchObject([{ delivered: 0.2, status: "ready" }, { delivered: 0.1, status: "ready" }]);
    const extras = buildReceiverLines([], [delivery(0.1, { id: "a" }), delivery(0.2, { id: "b" })]);
    expect(extras).toMatchObject([{ delivered: 0.1 }, { delivered: 0.2 }]);
    expect(extras.reduce((sum, line) => sum + line.delivered, 0)).toBeCloseTo(0.3);
  });

  it("uses the catalog unit or the materializer's EA default on legacy rows", () => {
    const item = { ...kale, unit_type: null };
    const legacy = order({ availability_items: { items: item }, unit_type: null });
    expect(buildReceiverLines([legacy], [delivery(8, { items: item, unit: "ea" })]))
      .toMatchObject([{ unit: "EA", delivered: 8, status: "ready" }]);
    expect(buildReceiverLines([order({ unit_type: null })], [delivery(8, { unit: null })]))
      .toMatchObject([{ unit: "LG", delivered: 8, status: "ready" }]);
  });
});


describe("kitchen receiving overview", () => {
  it("includes every regular and event order without crediting the same delivery twice", () => {
    const regular = order({ id: "regular", quantity_requested: 5, quantity_fulfilled: 5 });
    const event = order({ id: "event", quantity_requested: 3, quantity_fulfilled: 3 });
    const result = buildKitchenReceiving([
      { order_items: [regular], freeform_notes: "Regular note" },
      { order_items: [event], freeform_notes: "Event note", event_date: "2026-12-20" },
    ], { delivery_items: [delivery(8)] });
    expect(result.lines).toMatchObject([{ dbId: "regular", delivered: 5, isEvent: false }, { dbId: "event", delivered: 3, isEvent: true }]);
    expect(result.freeformNotes).toBe("Regular note\n\nEvent note");
    expect(result.lines.reduce((n, line) => n + line.delivered, 0)).toBe(8);
  });
  it("never marks an unlogged order as short just because other orders exist", () => {
    const pending = order({ quantity_fulfilled: null });
    expect(buildKitchenReceiving([{ order_items: [pending] }], null).lines[0].status).toBe("pending");
    expect(buildKitchenReceiving([{ order_items: [pending] }], { delivery_items: [] }).lines[0].status).toBe("pending");
    expect(buildKitchenReceiving([{ order_items: [pending] }], { closed_at:"now", delivery_items: [] }).lines[0].status).toBe("short");
  });
  it("shows quantity differences without altering reconciled status or combining units", () => {
    expect(receivingDifference({ ordered: 8, delivered: 16 })).toBe(8);
    expect(receivingDifference({ ordered: 8, delivered: 3 })).toBe(-5);
    expect(receivingDifference({ ordered: 0.3, delivered: 0.2 })).toBe(-0.1);
  });
  it("counts only persisted receipt timestamps", () => {
    expect(receivingProgress([{ receivedAt: null }, { receivedAt: "2026-12-20T12:00:00Z" }])).toEqual({ total: 2, checked: 1, remaining: 1, percent: 50 });
    expect(receivingProgress([])).toEqual({ total: 0, checked: 0, remaining: 0, percent: 0 });
  });
});

it("keeps repeated extras and their receiving checks independent in either order", () => {
  const rows = [delivery(1, { id: "old", received_at: "2026-12-30T10:00:00Z" }), delivery(2, { id: "new" })];
  for (const entries of [rows, [...rows].reverse()]) {
    const lines = buildReceiverLines([], entries);
    expect(receivingProgress(lines)).toMatchObject({ total: 2, checked: 1, remaining: 1 });
    expect(lines.find(l => !l.receivedAt)).toMatchObject({ dbId: "new", delivered: 2 });
    expect(lines.find(l => l.receivedAt)).toMatchObject({ dbId: "old", delivered: 1 });
  }
});

it("asks for a separate check on a late bonus of the same crop", () => {
  const late = delivery(2, { id: "50464558-abcd-8123-a456-789abcdef012", is_bonus: true });
  const kitchen = buildKitchenReceiving([{ order_items: [order({ received_at: "yesterday", picked_at: "yesterday" })] }],
    { delivery_items: [delivery(8), late] });
  expect(kitchen.lines).toMatchObject([
    { dbId: "order-1", delivered: 8, receivedAt: "yesterday" },
    { dbId: late.id, delivered: 2, receivedAt: null, status: "extra" },
  ]);
  expect(receivingProgress(kitchen.lines)).toMatchObject({ checked: 1, remaining: 1 });
});
