import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  buildLaneGroups,
  draftLaneKeys,
  groundRotations,
  rotationWarnings,
  rowsByQuadrant,
} from "@/lib/planting-calendar";
import type { PlantingRow } from "@/lib/planting-calendar";

const FAMILIES = new Map<string, string | null>([
  ["radish", "brassica"],
  ["turnip", "brassica"],
  ["lettuce", "aster"],
  ["fava", "legume"],
  ["mystery", null],
  ["flower", "other"],
]);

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
  harvest_end: "2027-01-20",
  termination_date: null,
  days_to_maturity: 28,
  quantity: null,
  quantity_unit: null,
  bed_feet: 5,
  location: null,
  location_place: "farm",
  location_quadrant: 1,
  location_rows: "4",
  notes: null,
  ...over,
});

const rotationsFor = (plantings: PlantingRow[]) =>
  groundRotations(plantings, buildLaneGroups(plantings, rowsByQuadrant(DEFAULT_FIELD_LAYOUT)), FAMILIES);

describe("rotation", () => {
  it("lists what has grown in each piece of ground, in the order it went in", () => {
    const turnip = row({ id: "t", crop_name: "Turnip", item_id: "turnip", sow_date: "2026-10-16", harvest_start: "2026-11-25", harvest_end: "2026-12-25", location_rows: "4-5" });
    const lettuce = row({ id: "l", crop_name: "Lettuce", variety: "Salanova", item_id: "lettuce", sow_date: "2027-02-01", harvest_start: "2027-03-18", harvest_end: "2027-04-17" });
    const rotations = rotationsFor([lettuce, turnip]);
    expect(rotations.map((r) => [r.label, r.crops.map((c) => `${c.label}:${c.family}`)])).toEqual([
      ["Quadrant 1 · Row 4", ["Turnip:brassica", "Lettuce · Salanova:aster"]],
      ["Quadrant 1 · Row 5", ["Turnip:brassica"]],
    ]);
    expect(rotations.every((r) => r.repeats.length === 0)).toBe(true);
  });

  it("notes a crop that follows another of the same family", () => {
    const turnip = row({ id: "t", crop_name: "Turnip", item_id: "turnip", sow_date: "2026-10-16", harvest_start: "2026-11-25", harvest_end: "2026-12-25" });
    const radish = row({ id: "r", sow_date: "2027-01-04", harvest_start: "2027-02-01", harvest_end: "2027-02-15" });
    expect(rotationsFor([turnip, radish])[0]!.repeats).toEqual([{ earlierId: "t", laterId: "r", family: "brassica", gapDays: 9 }]);
  });

  it("does not call crops that share the ground on the same days a clash — a succession is side by side", () => {
    const first = row({ id: "a" });
    const second = row({ id: "b", sow_date: "2026-12-07", harvest_start: "2027-01-04", harvest_end: "2027-02-03" });
    expect(rotationsFor([first, second])[0]!.repeats).toEqual([]);
  });

  it("looks only at the crop that came out last, and forgets ground left bare for more than two years", () => {
    const turnip = row({ id: "t", crop_name: "Turnip", item_id: "turnip", sow_date: "2026-01-10", harvest_start: "2026-02-20", harvest_end: "2026-03-20" });
    const lettuce = row({ id: "l", crop_name: "Lettuce", item_id: "lettuce", sow_date: "2026-04-01", harvest_start: "2026-05-15", harvest_end: "2026-06-15" });
    const radish = row({ id: "r", sow_date: "2026-07-01", harvest_start: "2026-07-29", harvest_end: "2026-08-12" });
    // Lettuce sat between the two brassicas.
    expect(rotationsFor([turnip, lettuce, radish])[0]!.repeats).toEqual([]);
    const muchLater = row({ id: "r2", sow_date: "2028-06-01", harvest_start: "2028-06-29", harvest_end: "2028-07-13" });
    expect(rotationsFor([turnip, muchLater])[0]!.repeats).toEqual([]);
  });

  it("never flags a crop with no family on record, no catalog item, or the catch-all family", () => {
    const a = row({ id: "a", item_id: "mystery", sow_date: "2026-01-10", harvest_start: "2026-02-20", harvest_end: "2026-03-20" });
    const b = row({ id: "b", item_id: "mystery", sow_date: "2026-04-01", harvest_start: "2026-05-01", harvest_end: "2026-05-20" });
    const c = row({ id: "c", item_id: null, sow_date: "2026-06-01", harvest_start: "2026-07-01", harvest_end: "2026-07-20" });
    const d = row({ id: "d", item_id: "flower", sow_date: "2026-08-01", harvest_start: "2026-09-01", harvest_end: "2026-09-20" });
    const e = row({ id: "e", item_id: "flower", sow_date: "2026-10-01", harvest_start: "2026-11-01", harvest_end: "2026-11-20" });
    const rotation = rotationsFor([a, b, c, d, e])[0]!;
    expect(rotation.crops.map((x) => x.family)).toEqual([null, null, null, "other", "other"]);
    expect(rotation.repeats).toEqual([]);
  });

  it("covers named ground inside a quadrant, and leaves out the greenhouse, cancelled plantings and unnamed farm ground", () => {
    const fava = row({ id: "f", crop_name: "Fava", item_id: "fava", location_quadrant: 3, location_rows: "Corn Field" });
    const trays = row({ id: "g", location_place: "greenhouse", location_quadrant: null, location_rows: null });
    const gone = row({ id: "x", status: "cancelled" });
    const somewhere = row({ id: "s", location_quadrant: null, location_rows: null });
    expect(rotationsFor([fava, trays, gone, somewhere]).map((r) => r.label)).toEqual(["Quadrant 3 · Corn Field"]);
  });
});

describe("placing a planting", () => {
  const turnip = row({ id: "t", crop_name: "Turnip", item_id: "turnip", sow_date: "2026-10-16", harvest_start: "2026-11-25", harvest_end: "2026-12-25", location_rows: "4-5" });
  const rotations = rotationsFor([turnip]);

  it("warns when the last crop out of the chosen ground was the same family", () => {
    const draft = row({ id: "new", sow_date: "2027-01-04", harvest_start: "2027-02-01", harvest_end: "2027-02-15", location_rows: "4, 6" });
    expect(
      rotationWarnings({ id: null, family: "brassica", span: { start: "2027-01-04", end: "2027-02-15" }, laneKeys: draftLaneKeys(draft) }, rotations),
    ).toEqual([{ where: "Quadrant 1 · Row 4", after: "Turnip", family: "brassica", familyLabel: "Brassicas", until: "2026-12-25" }]);
  });

  it("says nothing for another family, an unknown family, or a planting with no dates", () => {
    const keys = ["q1:r4"];
    const span = { start: "2027-01-04", end: "2027-02-15" };
    expect(rotationWarnings({ id: null, family: "aster", span, laneKeys: keys }, rotations)).toEqual([]);
    expect(rotationWarnings({ id: null, family: null, span, laneKeys: keys }, rotations)).toEqual([]);
    expect(rotationWarnings({ id: null, family: "brassica", span: null, laneKeys: keys }, rotations)).toEqual([]);
  });

  it("does not warn a planting about itself, or about a crop it shares the days with", () => {
    const span = { start: "2026-10-16", end: "2026-12-25" };
    expect(rotationWarnings({ id: "t", family: "brassica", span, laneKeys: ["q1:r4"] }, rotations)).toEqual([]);
    expect(rotationWarnings({ id: null, family: "brassica", span: { start: "2026-12-01", end: "2027-01-15" }, laneKeys: ["q1:r4"] }, rotations)).toEqual([]);
  });

  it("the ground on the form is its numbered rows or its named spot — never the greenhouse or an unnamed spot", () => {
    expect(draftLaneKeys(row({ id: "a", location_rows: "4-5" }))).toEqual(["q1:r4", "q1:r5"]);
    expect(draftLaneKeys(row({ id: "b", location_quadrant: null, location_rows: null, location: "Garlic field" }))).toEqual(["area:garlic field"]);
    expect(draftLaneKeys(row({ id: "c", location_quadrant: null, location_rows: null }))).toEqual([]);
    expect(draftLaneKeys(row({ id: "d", location_place: "greenhouse", location_quadrant: null, location_rows: null }))).toEqual([]);
  });
});
