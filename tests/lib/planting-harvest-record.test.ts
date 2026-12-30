import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  harvestTotals,
  isInHarvestOn,
  pickPlanting,
  pickSourcesByItem,
  plantingsInHarvest,
  readySoon,
  yieldReport,
} from "@/lib/planting-calendar";
import type { HarvestRecord, PlantingRow } from "@/lib/planting-calendar";

const LAYOUT = DEFAULT_FIELD_LAYOUT;

const row = (over: Partial<PlantingRow> & { id: string }): PlantingRow => ({
  crop_name: "Radish",
  variety: null,
  category: "roots",
  item_id: "radish",
  status: "planted",
  planting_stock: "seeds",
  sow_date: "2026-11-23",
  transplant_date: null,
  harvest_start: "2026-12-21",
  harvest_end: "2027-01-03",
  termination_date: null,
  days_to_maturity: 28,
  quantity: null,
  quantity_unit: null,
  bed_feet: 5,
  location: null,
  location_place: "farm",
  location_quadrant: 1,
  location_rows: "4-5",
  notes: null,
  ...over,
});

const record = (over: Partial<HarvestRecord> & { id: string }): HarvestRecord => ({
  planting_id: "a",
  harvested_on: "2026-12-21",
  quantity: 40,
  unit: "ea",
  source: "pick",
  field_estimate: false,
  order_item_id: null,
  notes: null,
  ...over,
});

describe("where a pick comes from", () => {
  it("a planting can be picked inside its harvest window", () => {
    const p = row({ id: "a" });
    expect(isInHarvestOn(p, "2026-12-20")).toBe(false);
    expect(isInHarvestOn(p, "2026-12-21")).toBe(true);
    expect(isInHarvestOn(p, "2027-01-03")).toBe(true);
    expect(isInHarvestOn(p, "2027-01-04")).toBe(false);
  });

  it("one marked as in harvest can still be picked for two weeks past its last day", () => {
    const p = row({ id: "a", status: "harvesting" });
    expect(isInHarvestOn(p, "2027-01-10")).toBe(true);
    expect(isInHarvestOn(p, "2027-01-17")).toBe(true);
    expect(isInHarvestOn(p, "2027-01-18")).toBe(false);
  });

  it("never a cancelled or pulled-out planting, or one with no harvest dates", () => {
    expect(isInHarvestOn(row({ id: "a", status: "cancelled" }), "2026-12-25")).toBe(false);
    expect(isInHarvestOn(row({ id: "a", status: "terminated" }), "2026-12-25")).toBe(false);
    expect(isInHarvestOn(row({ id: "a", harvest_start: null, harvest_end: null }), "2026-12-25")).toBe(false);
  });

  it("picks from the planting marked as in harvest first, then the one that has been in harvest longest", () => {
    const older = row({ id: "older", harvest_start: "2026-12-07", harvest_end: "2027-01-06", location_rows: "6-7" });
    const newer = row({ id: "newer" });
    const marked = row({ id: "marked", status: "harvesting", harvest_start: "2026-12-14", harvest_end: "2027-01-10", location_rows: "8" });
    expect(plantingsInHarvest([newer, older], "radish", "2026-12-28").map((p) => p.id)).toEqual(["older", "newer"]);
    expect(pickPlanting([newer, older, marked], "radish", "2026-12-28")?.id).toBe("marked");
    expect(pickPlanting([newer, older], "turnip", "2026-12-28")).toBeNull();
  });

  it("tells the pick list where each ordered crop is, and flags a crop the calendar knows but has none of in harvest", () => {
    const radish = row({ id: "a" });
    const second = row({ id: "b", harvest_start: "2026-12-14", harvest_end: "2027-01-10", location_rows: "6" });
    const turnip = row({ id: "t", crop_name: "Turnip", item_id: "turnip", harvest_start: "2027-02-01", harvest_end: "2027-02-20" });
    const sources = pickSourcesByItem([radish, second, turnip], ["radish", "turnip", "sunflower", "radish"], "2026-12-28");
    expect(sources.radish).toEqual({
      where: ["Farm · Quadrant 1 · Row 6", "Farm · Quadrant 1 · Rows 4-5"],
      whereEs: ["Granja · Cuadrante 1 · Hilera 6", "Granja · Cuadrante 1 · Hileras 4-5"],
      whereShort: ["Q1 R6", "Q1 R4-5"],
      noneInHarvest: false,
    });
    expect(sources.turnip).toEqual({ where: [], whereEs: [], whereShort: [], noneInHarvest: true });
    // Never planted through the calendar: nothing to say about it.
    expect(sources.sunflower).toBeUndefined();
  });

  it("a crop whose only planting was cancelled is not one the calendar knows", () => {
    expect(pickSourcesByItem([row({ id: "a", status: "cancelled" })], ["radish"], "2026-12-28")).toEqual({});
  });
});

describe("what a planting has given", () => {
  it("adds records up by unit", () => {
    expect(
      harvestTotals([record({ id: "1" }), record({ id: "2", quantity: 60 }), record({ id: "3", unit: "LG", quantity: 2 })]),
    ).toEqual([
      { unit: "ea", quantity: 100, picks: 2 },
      { unit: "lg", quantity: 2, picks: 1 },
    ]);
  });

  const crops = new Map([["radish", { name: "Radish", yield_per_row_ft: 12, yield_unit: "ea", harvest_window_days: 14 }]]);

  it("excludes estimates, legacy checkmarks and future picks from the crop report", () => {
    const result=yieldReport([row({id:"a"})], [
      record({id:"one",field_estimate:true}), record({id:"two",field_estimate:null}),
      record({id:"three",harvested_on:"2026-12-30"}),record({id:"four",source:"manual",quantity:3}),
      record({id:"five",field_estimate:false,quantity:7}),
    ], crops, LAYOUT,"2026-12-29");
    expect(result[0]).toMatchObject({picked:10,picks:2});
  });

  it("sets what was picked against what the plan expected, by planting and by crop", () => {
    const a = row({ id: "a" });
    const b = row({ id: "b", harvest_start: "2026-12-07", harvest_end: "2026-12-20", location_rows: "6" });
    const report = yieldReport(
      [a, b],
      [record({ id: "1" }), record({ id: "2", quantity: 50, harvested_on: "2026-12-28" }), record({ id: "3", planting_id: "b", quantity: 30, harvested_on: "2026-12-10" })],
      crops,
      LAYOUT,
      "2026-12-29",
    );
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({ crop: "Radish", unit: "ea", expected: 180, picked: 120, picks: 3 });
    expect(report[0]!.plantings.map((p) => [p.plantingId, p.expected, p.picked, p.picks, p.lastPick])).toEqual([
      ["a", 120, 90, 2, "2026-12-28"],
      ["b", 60, 30, 1, "2026-12-10"],
    ]);
  });

  it("lists a planting with an estimate once its harvest has begun, even with nothing recorded", () => {
    const report = yieldReport([row({ id: "a" })], [], crops, LAYOUT, "2026-12-22");
    expect(report[0]!.plantings[0]).toMatchObject({ expected: 120, picked: 0, picks: 0, lastPick: null });
    // Not yet in harvest and nothing recorded: nothing to compare.
    expect(yieldReport([row({ id: "a" })], [], crops, LAYOUT, "2026-12-01")).toEqual([]);
  });

  it("keeps amounts in another unit apart, and shows a crop with no estimate by what was recorded", () => {
    const report = yieldReport(
      [row({ id: "a" }), row({ id: "f", crop_name: "Fioretto", item_id: null, harvest_start: null, harvest_end: null })],
      [record({ id: "1" }), record({ id: "2", unit: "lg", quantity: 2 }), record({ id: "3", planting_id: "f", unit: "lbs", quantity: 3 })],
      crops,
      LAYOUT,
      "2026-12-29",
    );
    expect(report.map((c) => [c.crop, c.unit, c.expected, c.picked])).toEqual([
      ["Fioretto", "lbs", null, 3],
      ["Radish", "ea", 120, 40],
    ]);
    expect(report[1]!.plantings[0]!.otherUnits).toEqual([{ unit: "lg", quantity: 2, picks: 1 }]);
  });

  it("leaves cancelled plantings out", () => {
    expect(yieldReport([row({ id: "a", status: "cancelled" })], [record({ id: "1" })], crops, LAYOUT, "2026-12-29")).toEqual([]);
  });
});

describe("ready soon", () => {
  it("lists plantings whose first harvest is within the week, soonest first, and not the ones already in harvest", () => {
    const soon = row({ id: "soon", harvest_start: "2026-12-12" });
    const today = row({ id: "today", crop_name: "Turnip", harvest_start: "2026-12-07" });
    const later = row({ id: "later", harvest_start: "2026-12-15" });
    const picking = row({ id: "picking", status: "harvesting", harvest_start: "2026-12-08" });
    const past = row({ id: "past", harvest_start: "2026-12-01" });
    expect(readySoon([later, soon, picking, past, today], "2026-12-07").map((p) => p.id)).toEqual(["today", "soon"]);
    expect(readySoon([later], "2026-12-07", 10).map((p) => p.id)).toEqual(["later"]);
  });
});

describe("lineTraces", () => {
  const base = {
    crop_name: "Radish",
    item_id: "radish",
    status: "harvesting",
    sow_date: "2026-11-23",
    harvest_start: "2026-12-20",
    harvest_end: "2027-01-10",
    location_place: "farm",
    location_quadrant: 1,
  };
  it("uses the planting a pick was recorded against, else the only one in harvest, and never guesses between two", async () => {
    const { lineTraces } = await import("@/lib/planting-calendar");
    const a = { ...base, id: "a", location_rows: "4" } as never;
    const b = { ...base, id: "b", location_rows: "6", sow_date: "2026-12-01" } as never;
    const lines = [{ id: "l1", itemId: "radish" }, { id: "l2", itemId: "radish" }, { id: "l3", itemId: null }];
    expect(lineTraces(lines, [a], [], "2026-12-28")).toEqual({
      l1: "From Quadrant 1 · Row 4 · sown Nov 23",
      l2: "From Quadrant 1 · Row 4 · sown Nov 23",
    });
    expect(lineTraces(lines, [a, b], [{ planting_id: "b", order_item_id: "l2" }], "2026-12-28")).toEqual({
      l2: "From Quadrant 1 · Row 6 · sown Dec 1",
    });
  });
});

describe("lineSowDates", () => {
  it("gives a chef the sow date and nothing about the place", async () => {
    const { lineSowDates } = await import("@/lib/planting-calendar");
    const p = { id: "a", crop_name: "Radish", item_id: "radish", status: "harvesting", sow_date: "2026-11-23", harvest_start: "2026-12-20", harvest_end: "2027-01-10", location_place: "farm", location_quadrant: 1, location_rows: "4" } as never;
    expect(lineSowDates([{ id: "l1", itemId: "radish" }, { id: "l2", itemId: "mint" }], [p], [], "2026-12-28")).toEqual({ l1: "Sown Nov 23" });
  });
});
