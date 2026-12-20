/**
 * PressFarm.io review • 20 December 2026 • baseline f5e883f
 *
 * Regression tests for Phase 1. No network,
 * credentials, restaurant records or database required. Copy into tests/ and
 * run "npx vitest run tests/PressFarm.regression.test.ts" from the project root.
 * Fixtures contain no production data.
 */
import { describe, expect, it } from "vitest";
import { aggregateHarvest } from "@/lib/harvest";
import { availabilityBuckets } from "@/lib/forecasting/compute";
import { todayIso } from "@/lib/tasks/dates";
import { buildReceiverLines } from "@/lib/receiver-lines";
import { mapReorder } from "@/lib/order/reorder";
import { collectOrderedLines, type PickerSource } from "@/lib/order/lines";
import { DEFAULT_FIELD_LAYOUT, seedOrderList, type PlantingRow } from "@/lib/planting-calendar";
import { planDeliveryRows, summarizeSkips } from "@/lib/materialize-deliveries";

const kitchen = { id: "test-kitchen", name: "Test Kitchen" };
const item = { id: "test-basil", name: "Basil", unit_type: "lg", category: "herbs_leaves", default_price: 4 };
const date = "2026-12-20";
const pickedAt = "2026-12-20T15:00:00Z";
const line = (id: string, quantity: number, picked: boolean) => ({
  id, quantity_requested: quantity, quantity_fulfilled: null, is_shorted: false,
  unit_type: "lg", size_label: null, picked_at: picked ? pickedAt : null,
  availability_item: { item },
});

describe("01 • Harvest and receiving", () => {
  it("counts only actionable orders on the pick list", () => {
    const order = (status: string, quantity: number) => ({
      status, restaurant: kitchen, order_items: [line(status, quantity, false)],
    });
    const grid = aggregateHarvest([order("submitted", 2), order("cancelled", 6), order("draft", 3)]);
    expect(grid.categories.flatMap(c => c.rows).map(r => r.total)).toEqual([2]);
    expect(grid.totalLines).toBe(1);
  });

  it("reconciles a second pick or warns before accepting an incomplete delivery", () => {
    const order = (secondPicked: boolean) => ({
      id: "order", restaurant_id: kitchen.id, status: "in_progress",
      order_items: [
        { ...line("a", 2, true), variety_key: "Genovese" },
        { ...line("b", 3, secondPicked), variety_key: "Greek" },
      ],
    });
    const first = planDeliveryRows({ date, orders: [order(false)], existingDeliveries: [], existingDeliveryItems: [] });
    const logged = first.rowsToInsert.map(r => ({ ...r, id: "auto-row", delivery_id: "ticket" }));
    expect(logged.map(r => r.quantity)).toEqual([2]);
    const second = planDeliveryRows({
      date, orders: [order(true)],
      existingDeliveries: [{ id: "ticket", restaurant_id: kitchen.id, status: "logged" }],
      existingDeliveryItems: logged,
    });
    // This baseline planner exposes inserts and warnings. If switching to
    // updates, assert the final persisted total instead. Never add five more.
    const after = [...logged, ...second.rowsToInsert].reduce((sum, r) => sum + r.quantity, 0);
    expect(after).toBe(2);
    expect(summarizeSkips(second.skipped)).toContain("picked quantity exceeds");
    expect(second.skipped.some(s => s.reason === "quantity_conflict")).toBe(true);
  });

  it("does not double a picked row when its existing log is reclassified as a bonus", () => {
    const ordered = { ...line("a", 2, true), availability_items: { items: item } };
    const reclassified = { id: "original-log", items: item, quantity: 2, unit: "lg", is_bonus: true, added_as_extra: false };
    const rows = buildReceiverLines([ordered], [reclassified]);
    expect(rows.reduce((sum, r) => sum + r.delivered, 0)).toBe(2);
  });

  it("still includes a genuinely additional bonus", () => {
    const ordered = { ...line("a", 2, true), availability_items: { items: item } };
    const extra = { id: "added-extra", items: item, quantity: 1, unit: "lg", is_bonus: true, added_as_extra: true };
    const rows = buildReceiverLines([ordered], [extra]);
    expect(rows.reduce((sum, r) => sum + r.delivered, 0)).toBe(3);
  });
});

describe("02 • Chef selections", () => {
  it("requires review when the previously ordered container has disappeared", () => {
    const prior = (quantity: number, colorKey: string) => ({
      itemId: "pepper", itemName: "Peppers", quantity, unitType: "sm",
      colorKey, varietyKey: null, menuSection: null, sizeLabel: null,
    });
    const target = {
      id: "offer", status: "available", available_units: "lg", available_sizes: null,
      available_colors: null, available_varieties: null,
      item: { id: "pepper", name: "Peppers", unit_type: "sm,lg", color: "red,yellow" },
    };
    const mapped = mapReorder([prior(1, "red"), prior(2, "yellow")], [target]);
    const lines = collectOrderedLines(
      [{ ai: target as PickerSource["ai"], section: "regular" }],
      { quantities: mapped.quantities, itemColors: mapped.colors, itemVarieties: mapped.varieties, itemNotes: {} },
    );
    expect({
      flagged: mapped.missing,
      unconfirmed: lines.map(l => [l.quantity, l.unit, l.colors]),
    }).toEqual({ flagged: ["Peppers"], unconfirmed: [] });
  });
});

describe("03 • Farm calendar and supply", () => {
  it.each([
    ["2026-12-21T00:01:00Z", "2026-12-20"],
    ["2026-07-10T00:01:00Z", "2026-07-09"],
    ["2026-12-21T08:01:00Z", "2026-12-21"],
  ])("uses the Pacific farm date at %s", (instant, expected) => {
    expect(todayIso(new Date(instant))).toBe(expected);
  });

  it("includes an already-open planting exactly once without collapsing different beds", () => {
    const planting = {
      id: "plot-a", crop_name: "Turnip", category: "roots", variety: null, item_id: null,
      sow_date: "2026-11-05", transplant_date: null, harvest_start: "2026-12-16",
      harvest_end: "2026-12-25", termination_date: null, days_to_maturity: 41,
      quantity: 5, quantity_unit: "lbs", harvest_unit: "lbs", status: "planted", season: 2026,
    };
    const plan = availabilityBuckets(date, {
      plantings: [planting, { ...planting, id: "plot-b", quantity: 3 }], crops: [], batches: [],
    });
    expect(plan.now.map(r => r.estimate).sort()).toEqual(["~3 lbs", "~5 lbs"]);
  });

  it("allocates a seed lot once across variety-specific and flexible demand", () => {
    const planting = (id: string, variety: string | null, sow_date: string): PlantingRow => ({
      id, crop_name: "Radish", variety, category: "roots", item_id: "radish", status: "planned",
      planting_stock: "seeds", sow_date, transplant_date: null, harvest_start: null,
      harvest_end: null, termination_date: null, days_to_maturity: 28, quantity: null, quantity_unit: null,
      bed_feet: 5, location: null, location_place: "farm", location_quadrant: 1, location_rows: "4-5", notes: null,
    });
    const a = planting("a", "Cherry Belle", "2026-12-21");
    const b = planting("b", null, "2027-01-04");
    const crops = new Map([["radish", { name: "Radish", seeds_per_row_ft: 24, seeds_per_cell: null }]]);
    const lot = { id: "one-lot", itemId: "radish", variety: "Cherry Belle", onHand: 240,
      unit: "seeds", status: "active", packedForYear: 2026 };
    for (const rows of [[a, b], [b, a]]) {
      const plan = seedOrderList(rows, crops, [lot], DEFAULT_FIELD_LAYOUT, { start: date, end: "2027-12-01" });
      expect(plan.reduce((sum, p) => sum + p.seedsNeeded, 0)).toBe(480);
      expect(plan.reduce((sum, p) => sum + (p.toOrder ?? 0), 0)).toBe(240);
    }
  });
});

