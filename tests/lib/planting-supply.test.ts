import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  aboutAmount,
  expectedYield,
  isShortWeek,
  plantingRowFeet,
  sizeFromTarget,
  splitOverRows,
  weekStart,
  weeklyDemand,
  weeklySupply,
  weeksIn,
} from "@/lib/planting-calendar";
import type { OrderedLine, PlantingRow } from "@/lib/planting-calendar";

const LAYOUT = DEFAULT_FIELD_LAYOUT; // Q1 and Q3 rows are 25 ft, Q2 and Q4 28 ft
const RADISH = { yield_per_row_ft: 12, yield_unit: "ea", harvest_window_days: 14 };

const row = (over: Partial<PlantingRow> = {}): PlantingRow => ({
  id: "p1",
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

describe("feet of row", () => {
  it("is the feet of each row times its rows", () => {
    expect(plantingRowFeet(row(), LAYOUT)).toBe(10);
    expect(plantingRowFeet(row({ location_rows: "4" }), LAYOUT)).toBe(5);
  });

  it("is the whole row when no feet are entered", () => {
    expect(plantingRowFeet(row({ bed_feet: null }), LAYOUT)).toBe(50);
    expect(plantingRowFeet(row({ bed_feet: null, location_quadrant: 2, location_rows: "1-3" }), LAYOUT)).toBe(84);
  });

  it("reads an amount in row feet the way the row map does", () => {
    expect(plantingRowFeet(row({ bed_feet: null, quantity: 5, quantity_unit: "row_ft" }), LAYOUT)).toBe(10);
  });

  it("is not known for ground outside the numbered rows with no feet on record", () => {
    const corn = row({ bed_feet: null, location_quadrant: 3, location_rows: "Corn Field", quantity: 2, quantity_unit: "rows" });
    expect(plantingRowFeet(corn, LAYOUT)).toBeNull();
    expect(plantingRowFeet(row({ bed_feet: null, location_quadrant: null, location_rows: null }), LAYOUT)).toBeNull();
    expect(plantingRowFeet(row({ bed_feet: null, location_quadrant: null, location_rows: null, quantity: 40, quantity_unit: "row_ft" }), LAYOUT)).toBe(40);
  });
});

describe("what a planting should give", () => {
  it("is its feet of row times the crop's yield per foot, spread over the days it is picked", () => {
    expect(expectedYield(row(), RADISH, LAYOUT)).toEqual({ total: 120, unit: "ea", days: 14, perWeek: 60, feet: 10 });
  });

  it("does not grow with a longer harvest — only the weekly figure changes", () => {
    const longer = expectedYield(row({ harvest_end: "2027-01-17" }), RADISH, LAYOUT)!;
    expect(longer.total).toBe(120);
    expect(longer.days).toBe(28);
    expect(longer.perWeek).toBe(30);
  });

  it("is not known without a yield, a unit, the feet or a harvest", () => {
    expect(expectedYield(row(), { ...RADISH, yield_per_row_ft: null }, LAYOUT)).toBeNull();
    expect(expectedYield(row(), { ...RADISH, yield_unit: null }, LAYOUT)).toBeNull();
    expect(expectedYield(row({ bed_feet: null, location_quadrant: null, location_rows: null }), RADISH, LAYOUT)).toBeNull();
    expect(expectedYield(row({ harvest_start: null, harvest_end: null }), { ...RADISH, harvest_window_days: null }, LAYOUT)).toBeNull();
  });
});

describe("sizing a planting from what the kitchen needs", () => {
  it("one sowing when the weeks fit inside one harvest", () => {
    // 60 a week for 2 weeks = 120, at 12 a foot = 10 ft.
    expect(sizeFromTarget(RADISH, { perWeek: 60, weeks: 2 })).toEqual({ sowings: 1, everyDays: 14, feetPerSowing: 10, harvestDays: 14 });
    // The row continues producing during week two. Week one must still yield 60.
    const one = sizeFromTarget(RADISH, { perWeek: 60, weeks: 1 })!;
    expect(one).toMatchObject({ sowings: 1, feetPerSowing: 10 });
    expect(expectedYield(row({bed_feet:one.feetPerSowing,location_rows:"4"}), RADISH, LAYOUT)?.perWeek).toBeCloseTo(60);
  });

  it("more sowings, one harvest apart, when the weeks run longer", () => {
    expect(sizeFromTarget(RADISH, { perWeek: 60, weeks: 8 })).toEqual({ sowings: 4, everyDays: 14, feetPerSowing: 10, harvestDays: 14 });
    expect(sizeFromTarget(RADISH, { perWeek: 60, weeks: 5 })).toMatchObject({ sowings: 3 });
  });

  it("rounds feet up to a whole foot, never to none", () => {
    expect(sizeFromTarget(RADISH, { perWeek: 13, weeks: 2 })).toMatchObject({ feetPerSowing: 3 });
    expect(sizeFromTarget(RADISH, { perWeek: 1, weeks: 1 })).toMatchObject({ feetPerSowing: 1 });
  });

  it("gives nothing without the crop's numbers or a real target", () => {
    expect(sizeFromTarget({ ...RADISH, yield_per_row_ft: null }, { perWeek: 60, weeks: 8 })).toBeNull();
    expect(sizeFromTarget({ ...RADISH, harvest_window_days: null }, { perWeek: 60, weeks: 8 })).toBeNull();
    expect(sizeFromTarget(RADISH, { perWeek: 0, weeks: 8 })).toBeNull();
    expect(sizeFromTarget(RADISH, { perWeek: Infinity, weeks: 1 })).toBeNull();
    expect(sizeFromTarget(RADISH, { perWeek: 6, weeks: Infinity })).toBeNull();
    expect(sizeFromTarget(RADISH, { perWeek: 60, weeks: Number.NaN })).toBeNull();
  });

  it("lays the feet over rows: more rows when one is too short, never fewer than the rows chosen", () => {
    expect(splitOverRows(10, 25, 0)).toEqual({ rows: 1, feetEach: 10 });
    expect(splitOverRows(40, 25, 1)).toEqual({ rows: 2, feetEach: 20 });
    expect(splitOverRows(10, 25, 2)).toEqual({ rows: 2, feetEach: 5 });
    expect(splitOverRows(35, 25, 0)).toEqual({ rows: 2, feetEach: 17.5 });
    expect(splitOverRows(40, null, 0)).toEqual({ rows: 1, feetEach: 40 });
  });
});

describe("the plan, week by week", () => {
  it("weeks start on Monday", () => {
    expect(weekStart("2026-12-07")).toBe("2026-12-07"); // a Monday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // the Sunday after
    expect(weekStart("2027-01-01")).toBe("2026-12-28");
    expect(weeksIn({ start: "2026-12-09", end: "2026-12-22" })).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
  });

  const crops = new Map([
    ["radish", { itemId: "radish", name: "Radish", unit: "ea", ...RADISH }],
    ["turnip", { itemId: "turnip", name: "Turnip", unit: "ea", yield_per_row_ft: null, yield_unit: null, harvest_window_days: null }],
  ]);
  const range = { start: "2026-12-07", end: "2027-01-31" };

  it("spreads a planting's total over the weeks it is picked", () => {
    // Picked Mon 12-21 → Sun 01-03: 14 days, 120 in all → 60 in each of two weeks.
    const plan = weeklySupply([row()], crops, LAYOUT, range);
    expect(plan.crops).toHaveLength(1);
    expect(plan.crops[0]).toMatchObject({ itemId: "radish", unit: "ea", plantings: 1, byWeek: { "2026-12-21": 60, "2026-12-28": 60 } });
    expect(plan.weeks[0]).toBe("2026-12-07");
  });

  it("gives a week only the days of the harvest that fall in it, and adds sowings together", () => {
    // Picked Thu 12-24 → Wed 01-06: 4 days, 7 days, 3 days.
    const shifted = row({ id: "p2", harvest_start: "2026-12-24", harvest_end: "2027-01-06" });
    const plan = weeklySupply([row(), shifted], crops, LAYOUT, range);
    const perDay = 120 / 14;
    expect(plan.crops[0]!.plantings).toBe(2);
    expect(plan.crops[0]!.byWeek["2026-12-21"]).toBeCloseTo(60 + perDay * 4);
    expect(plan.crops[0]!.byWeek["2026-12-28"]).toBeCloseTo(120);
    expect(plan.crops[0]!.byWeek["2027-01-04"]).toBeCloseTo(perDay * 3);
  });

  it("counts only the part of a harvest inside the range", () => {
    const plan = weeklySupply([row()], crops, LAYOUT, { start: "2026-12-28", end: "2027-01-31" });
    expect(plan.crops[0]!.byWeek).toEqual({ "2026-12-28": 60 });
  });

  it("lists plantings in harvest that could not be counted, with the reason — never a silent zero", () => {
    const plan = weeklySupply(
      [
        row({ id: "a", item_id: null, crop_name: "Fioretto" }),
        row({ id: "b", item_id: "turnip", crop_name: "Turnip" }),
        row({ id: "c", bed_feet: null, location_quadrant: 3, location_rows: "Corn Field" }),
        row({ id: "d", status: "cancelled" }),
        row({ id: "e", harvest_start: "2027-06-01", harvest_end: "2027-06-14" }),
      ],
      crops,
      LAYOUT,
      range,
    );
    expect(plan.crops).toEqual([]);
    expect(plan.unknown).toEqual([
      { plantingId: "a", label: "Fioretto", reason: "no catalog item" },
      { plantingId: "b", label: "Turnip", reason: "no yield per foot" },
      { plantingId: "c", label: "Radish", reason: "no feet of row" },
    ]);
  });

  it("writes an expected amount no more exactly than it deserves", () => {
    expect(aboutAmount(0)).toBe("0");
    expect(aboutAmount(0.4)).toBe("under 1");
    expect(aboutAmount(3.3)).toBe("3.5");
    expect(aboutAmount(4)).toBe("4");
    expect(aboutAmount(59.6)).toBe("60");
  });
});

describe("what the kitchens have been ordering", () => {
  const units = new Map([["radish", "ea"]]);
  const range = { start: "2026-10-12", end: "2026-12-06" }; // eight weeks
  const line = (over: Partial<OrderedLine> = {}): OrderedLine => ({ itemId: "radish", unit: "ea", quantity: 40, date: "2026-11-05", ...over });

  it("averages what was ordered over the weeks, in the crop's yield unit only", () => {
    const demand = weeklyDemand([line(), line({ quantity: 120, date: "2026-11-19" }), line({ unit: "lg", quantity: 2 })], units, range);
    expect(demand.get("radish")).toEqual({ perWeek: 20, otherUnitLines: 1 });
  });

  it("reads a line with no unit as the crop's unit, and leaves out other crops, other dates and empty lines", () => {
    const demand = weeklyDemand(
      [line({ unit: null, quantity: 80 }), line({ itemId: "kale" }), line({ date: "2026-12-07" }), line({ quantity: 0 })],
      units,
      range,
    );
    expect(demand.get("radish")).toEqual({ perWeek: 10, otherUnitLines: 0 });
    expect(demand.has("kale")).toBe(false);
  });

  it("calls a week short only when it is clearly under what was being ordered", () => {
    expect(isShortWeek(0, 20)).toBe(true);
    expect(isShortWeek(17, 20)).toBe(true);
    expect(isShortWeek(18.5, 20)).toBe(false);
    expect(isShortWeek(0, 0)).toBe(false);
  });
});

it("only uses explicit Corn Field lengths and counts each numbered lane once",()=>{
  const p=row({location_quadrant:3,location_rows:"Corn Field 1–3, 2"});
  expect(plantingRowFeet(p,LAYOUT)).toBe(15);
  expect(plantingRowFeet({...p,bed_feet:null},LAYOUT)).toBeNull();
});
