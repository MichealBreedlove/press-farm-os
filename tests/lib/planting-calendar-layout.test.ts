import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  buildLaneGroups,
  feetPerRow,
  feetText,
  findRowOverflows,
  parseFieldLayout,
  parseRowLaneKey,
  quadrantFill,
  rowFeetFor,
  rowUseOn,
  rowsByQuadrant,
  rowsWithRoom,
  sanitizeFieldLayout,
  timelineWindow,
} from "@/lib/planting-calendar";
import type { FieldLayout, PlantingRow } from "@/lib/planting-calendar";

function planting(over: Partial<PlantingRow> = {}): PlantingRow {
  return {
    id: "p1",
    crop_name: "Radish",
    variety: null,
    category: "fruit",
    item_id: null,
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
    location: null,
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4",
    notes: null,
    ...over,
  };
}

const LAYOUT = DEFAULT_FIELD_LAYOUT;
const groupsFor = (list: PlantingRow[], layout: FieldLayout = LAYOUT) => buildLaneGroups(list, rowsByQuadrant(layout));

describe("field layout", () => {
  it("starts from what Micheal gave: left rows 25 ft, right rows 28 ft", () => {
    expect(LAYOUT.quadrants[1]).toEqual({ rows: 12, rowFeet: 25 });
    expect(LAYOUT.quadrants[2]).toEqual({ rows: 12, rowFeet: 28 });
    expect(LAYOUT.quadrants[3]).toEqual({ rows: 13, rowFeet: 25 });
    expect(LAYOUT.quadrants[4]).toEqual({ rows: 18, rowFeet: 28 });
    expect(rowsByQuadrant(LAYOUT)).toEqual({ 1: 12, 2: 12, 3: 13, 4: 18 });
  });

  it("reads a saved layout and falls back when it is missing or broken", () => {
    expect(parseFieldLayout(null)).toBe(LAYOUT);
    expect(parseFieldLayout("{not json")).toBe(LAYOUT);
    expect(parseFieldLayout('{"quadrants":{}}')).toBe(LAYOUT);
    expect(parseFieldLayout('{"quadrants":{"1":{"rows":22,"rowFeet":25},"2":{"rows":14,"rowFeet":null}}}')).toEqual({
      quadrants: { 1: { rows: 22, rowFeet: 25 }, 2: { rows: 14, rowFeet: null } },
    });
  });

  it("takes the form's text values and drops what makes no sense", () => {
    expect(
      sanitizeFieldLayout({
        quadrants: {
          1: { rows: "22", rowFeet: "25.04" },
          2: { rows: "14", rowFeet: "" },
          3: { rows: "0", rowFeet: "25" },
          4: { rows: "18", rowFeet: "-3" },
          99: { rows: "5", rowFeet: "25" },
        },
      }),
    ).toEqual({ quadrants: { 1: { rows: 22, rowFeet: 25 }, 2: { rows: 14, rowFeet: null }, 4: { rows: 18, rowFeet: null } } });
    expect(sanitizeFieldLayout(null)).toBeNull();
    expect(sanitizeFieldLayout({ quadrants: { 1: { rows: 1.5 } } })).toBeNull();
  });

  it("knows a row lane and its length", () => {
    expect(parseRowLaneKey("q2:r5")).toEqual({ quadrant: 2, row: 5 });
    expect(parseRowLaneKey("q3:x:corn field")).toBeNull();
    expect(rowFeetFor("q2:r5", LAYOUT)).toBe(28);
    expect(rowFeetFor("q1:r5", LAYOUT)).toBe(25);
    expect(rowFeetFor("q9:r1", LAYOUT)).toBeNull();
    expect(rowFeetFor("greenhouse", LAYOUT)).toBeNull();
  });

  it("writes feet without a trailing zero", () => {
    expect(feetText(25)).toBe("25");
    expect(feetText(12.5)).toBe("12.5");
    expect(feetText(7.04)).toBe("7");
  });
});

describe("feetPerRow", () => {
  it("uses the feet entered, then an amount in row feet, else the whole row", () => {
    expect(feetPerRow(planting({ bed_feet: 10 }))).toBe(10);
    expect(feetPerRow(planting({ quantity: 5, quantity_unit: "row_ft" }))).toBe(5);
    expect(feetPerRow(planting({ bed_feet: 10, quantity: 5, quantity_unit: "row_ft" }))).toBe(10);
    expect(feetPerRow(planting({ quantity: 2, quantity_unit: "trays" }))).toBeNull();
    expect(feetPerRow(planting({ bed_feet: 0 }))).toBeNull();
    expect(feetPerRow(planting())).toBeNull();
  });
});

describe("backup crops", () => {
  it("share the row of the crop they stand in for without filling it twice", () => {
    const list = [planting({ id: "basil", crop_name: "Thai Basil (maybe)" }), planting({ id: "shiso", crop_name: "Shiso (backup if no Thai Basil)" })];
    const groups = groupsFor(list);
    expect(groups.find((g) => g.key === "q1")!.lanes[3]!.plantingIds).toEqual(["basil", "shiso"]);
    expect(findRowOverflows(list, groups, LAYOUT)).toEqual([]);
    expect(rowUseOn(list, groups, LAYOUT, "2026-12-01")["q1:r4"]).toEqual({ used: 25, rowFeet: 25 });
  });
});

describe("rowUseOn", () => {
  it("adds up the feet in a row on a day", () => {
    const a = planting({ id: "a", bed_feet: 5 });
    const b = planting({ id: "b", crop_name: "Turnip", bed_feet: 10 });
    const use = rowUseOn([a, b], groupsFor([a, b]), LAYOUT, "2026-12-07");
    expect(use).toEqual({ "q1:r4": { used: 15, rowFeet: 25 } });
  });

  it("counts a planting with no feet as the whole row, and same-crop sowings with no feet once", () => {
    const a = planting({ id: "a" });
    const b = planting({ id: "b", sow_date: "2026-12-07", harvest_start: "2027-01-04", harvest_end: "2027-02-03" });
    expect(rowUseOn([a, b], groupsFor([a, b]), LAYOUT, "2026-12-10")["q1:r4"]).toEqual({ used: 25, rowFeet: 25 });
  });

  it("leaves out rows with nothing in the ground that day", () => {
    const a = planting({ id: "a", bed_feet: 5 });
    expect(rowUseOn([a], groupsFor([a]), LAYOUT, "2026-10-01")).toEqual({});
    expect(rowUseOn([a], groupsFor([a]), LAYOUT, "2027-01-21")).toEqual({});
  });

  it("counts whole rows where a quadrant has no length on record", () => {
    const layout: FieldLayout = { quadrants: { 1: { rows: 12, rowFeet: null } } };
    const a = planting({ id: "a", bed_feet: 5 });
    expect(rowUseOn([a], groupsFor([a], layout), layout, "2026-12-07")["q1:r4"]).toEqual({ used: 1, rowFeet: null });
  });
});

describe("findRowOverflows", () => {
  it("lets several crops share a row while their feet fit", () => {
    const a = planting({ id: "a", bed_feet: 10 });
    const b = planting({ id: "b", crop_name: "Turnip", bed_feet: 10 });
    const c = planting({ id: "c", crop_name: "Fava", bed_feet: 5 });
    expect(findRowOverflows([a, b, c], groupsFor([a, b, c]), LAYOUT)).toEqual([]);
  });

  it("reports a row with more feet booked than it has, for the days it is over", () => {
    const a = planting({ id: "a", bed_feet: 15 });
    const b = planting({ id: "b", crop_name: "Turnip", bed_feet: 15, sow_date: "2026-12-10", harvest_start: "2027-01-10", harvest_end: "2027-02-09" });
    const c = planting({ id: "c", crop_name: "Fava", bed_feet: 5, sow_date: "2027-03-01", harvest_start: "2027-04-20", harvest_end: "2027-05-20" });
    expect(findRowOverflows([a, b, c], groupsFor([a, b, c]), LAYOUT)).toEqual([
      {
        laneKey: "q1:r4",
        laneLabel: "Quadrant 1 · Row 4",
        span: { start: "2026-12-10", end: "2027-01-20" },
        used: 30,
        rowFeet: 25,
        plantingIds: ["a", "b"],
      },
    ]);
  });

  it("still flags two different crops with no feet on the same days", () => {
    const a = planting({ id: "a" });
    const b = planting({ id: "b", crop_name: "Turnip" });
    const found = findRowOverflows([a, b], groupsFor([a, b]), LAYOUT);
    expect(found).toHaveLength(1);
    expect(found[0]!.used).toBe(50);
  });

  it("does not flag successions of one crop with no feet entered", () => {
    const a = planting({ id: "a" });
    const b = planting({ id: "b", sow_date: "2026-12-07", harvest_start: "2027-01-04", harvest_end: "2027-02-03" });
    expect(findRowOverflows([a, b], groupsFor([a, b]), LAYOUT)).toEqual([]);
  });

  it("uses the longer rows on the right side", () => {
    const a = planting({ id: "a", location_quadrant: 2, bed_feet: 14 });
    const b = planting({ id: "b", crop_name: "Turnip", location_quadrant: 2, bed_feet: 14 });
    expect(findRowOverflows([a, b], groupsFor([a, b]), LAYOUT)).toEqual([]);
    const c = planting({ id: "c", crop_name: "Fava", location_quadrant: 2, bed_feet: 1 });
    expect(findRowOverflows([a, b, c], groupsFor([a, b, c]), LAYOUT)[0]!.used).toBe(29);
  });

  it("falls back to two-crops-same-days where no length is on record", () => {
    const layout: FieldLayout = { quadrants: { 1: { rows: 12, rowFeet: null } } };
    const a = planting({ id: "a", bed_feet: 5 });
    const b = planting({ id: "b", crop_name: "Turnip", bed_feet: 5 });
    const found = findRowOverflows([a, b], groupsFor([a, b], layout), layout);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ used: 2, rowFeet: null });
  });
});

describe("rowsWithRoom", () => {
  const radish = planting({ id: "radish", bed_feet: 20 });
  const turnip = planting({ id: "turnip", crop_name: "Turnip", location_rows: "5" });
  const all = [radish, turnip];
  const span = { start: "2026-12-15", end: "2027-02-01" };

  it("lists rows with the feet free for the whole stretch", () => {
    const rows = rowsWithRoom(all, groupsFor(all), LAYOUT, span, 5).filter((r) => r.quadrant === 1);
    expect(rows.map((r) => r.row)).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12]);
    expect(rows.find((r) => r.row === 4)!.free).toBe(5);
    expect(rows.find((r) => r.row === 1)!.free).toBe(25);
  });

  it("needs an empty row when no feet are given", () => {
    const rows = rowsWithRoom(all, groupsFor(all), LAYOUT, span, null).filter((r) => r.quadrant === 1);
    expect(rows.map((r) => r.row)).toEqual([1, 2, 3, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("finds a row free again once the crop in it is out", () => {
    const later = { start: "2027-02-01", end: "2027-03-15" };
    expect(rowsWithRoom(all, groupsFor(all), LAYOUT, later, null).filter((r) => r.quadrant === 1)).toHaveLength(12);
  });

  it("does not let a planting block its own row", () => {
    const rows = rowsWithRoom(all, groupsFor(all), LAYOUT, span, null, "turnip").filter((r) => r.quadrant === 1);
    expect(rows.map((r) => r.row)).toContain(5);
  });

  it("never offers a row shorter than what is asked for", () => {
    expect(rowsWithRoom([], groupsFor([]), LAYOUT, span, 26).every((r) => r.quadrant === 2 || r.quadrant === 4)).toBe(true);
  });

  it("offers unmeasured rows only when they are empty", () => {
    const layout: FieldLayout = { quadrants: { 1: { rows: 6, rowFeet: null } } };
    const rows = rowsWithRoom(all, groupsFor(all, layout), layout, span, 5);
    expect(rows.map((r) => r.row)).toEqual([1, 2, 3, 6]);
    expect(rows[0]!.free).toBeNull();
  });
});

describe("quadrantFill", () => {
  it("gives the share of the quadrant's row feet in use, week by week", () => {
    const a = planting({ id: "a", location_rows: "1-3" });
    const groups = groupsFor([a]);
    const win = timelineWindow(2026, 12, 1);
    const fill = quadrantFill([a], groups[0]!, LAYOUT, win);
    expect(fill.map((f) => f.date)).toEqual(["2026-12-01", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    // 3 of 12 rows of 25 ft are taken all month.
    expect(fill.every((f) => Math.abs(f.share - 0.25) < 1e-9)).toBe(true);
  });

  it("is empty for a group with no numbered rows", () => {
    const g = planting({ id: "g", location_place: "greenhouse", location_quadrant: null, location_rows: null });
    const groups = groupsFor([g]);
    const greenhouse = groups.find((x) => x.key === "greenhouse")!;
    expect(quadrantFill([g], greenhouse, LAYOUT, timelineWindow(2026, 12, 1))).toEqual([]);
  });
});
