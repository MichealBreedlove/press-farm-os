import { describe, expect, it } from "vitest";
import { DEFAULT_FIELD_LAYOUT, parseYieldRules, plantingYields, yieldCell, yieldTable, yieldTableNotes } from "@/lib/planting-calendar";
import type { CropYieldNumbers, PlantingRow, YieldRule } from "@/lib/planting-calendar";

const RULES: YieldRule[] = [
  { crop: ["radish"], what: "radishes", gives: "once", per: "foot", rate: [12, 6, 18] },
  { crop: ["bean"], what: "flowers", gives: "weekly", per: "foot", rate: [2, 1, 3], maxWeeks: 4 },
  {
    crop: ["pea"], what: "pods", gives: "once", per: "foot", rate: [40, 20, 60],
    or: { what: "flowers", gives: "once", per: "foot", rate: [60, 30, 90] },
    also: { what: "LG tendrils", gives: "once", per: "foot", rate: [0.2, 0.1, 0.4] },
  },
  { crop: ["lavender"], what: "stems", gives: "yearly", per: "foot", rate: [100, 50, 200], months: { "6": 3, "7": 1 } },
  { crop: ["viola"], what: "flowers", gives: "yearly", per: "foot", rate: [100, 50, 200] },
];

let n = 0;
const row = (over: Partial<PlantingRow> = {}): PlantingRow => ({
  id: `p${++n}`, crop_name: "Radish", variety: null, category: null, item_id: null, status: "planned", planting_stock: null,
  sow_date: "2027-03-01", transplant_date: null, harvest_start: "2027-04-21", harvest_end: null, termination_date: "2027-05-20",
  days_to_maturity: null, quantity: null, quantity_unit: null, location: null, location_place: "farm",
  location_quadrant: 1, location_rows: "4", notes: null, ...over,
});
const table = (rows: PlantingRow[], crops = new Map<string, CropYieldNumbers>(), all = rows) =>
  yieldTable(rows, { rules: RULES, crops, layout: DEFAULT_FIELD_LAYOUT, all, year: 2027 });
const near = (list: number[]) => list.map((v) => Math.round(v * 100) / 100);

describe("yieldTable", () => {
  it("adds every row of a crop together and splits it over the months it is picked", () => {
    // 25 ft x 12 = 300 a row over 30 days: 10 days in April, 20 in May.
    const t = table([row(), row({ location_rows: "5", variety: "French Breakfast" })]);
    expect(t.crops).toHaveLength(1);
    const line = t.crops[0]!.lines[0]!;
    expect(near(line.months!)).toEqual([0, 0, 0, 200, 400, 0, 0, 0, 0, 0, 0, 0]);
    expect(line.year).toBeCloseTo(600);
    expect(line.week).toBeCloseTo(140); // 20 a day while it is picked
  });

  it("counts only the part of a harvest that falls in the year", () => {
    const line = table([row({ harvest_start: "2026-12-22", termination_date: "2027-01-20", sow_date: "2026-11-01" })]).crops[0]!.lines[0]!;
    expect(line.year).toBeCloseTo(200);
    expect(line.months![0]).toBeCloseTo(200);
    expect(table([row({ sow_date: "2026-01-01", harvest_start: "2026-03-01", termination_date: "2026-04-01" })]).crops).toEqual([]);
  });

  it("stops a crop picked over and over at its last good week", () => {
    const line = table([row({ crop_name: "Beans", harvest_start: "2027-06-01", termination_date: "2027-09-30" })]).crops[0]!.lines[0]!;
    expect(line.year).toBeCloseTo(200); // 50 a week for 4 weeks, all in June
    expect(line.months![5]).toBeCloseTo(200);
    expect(line.week).toBeCloseTo(50);
  });

  it("keeps one-or-the-other and extra pickings on their own lines", () => {
    expect(table([row({ crop_name: "Snap peas" })]).crops[0]!.lines.map((l) => [l.what, Math.round(l.year)])).toEqual([["pods", 1000], ["or flowers", 1500], ["and LG tendrils", 5]]);
  });

  it("follows a yearly crop's months, and says when they are not known", () => {
    const perennial = { sow_date: "2025-01-01", harvest_start: null, termination_date: "2028-12-31" };
    const [lavender, violas] = table([row({ ...perennial, crop_name: "Lavender" }), row({ ...perennial, crop_name: "Violas", location_rows: "5" })]).crops;
    expect(near(lavender!.lines[0]!.months!).slice(5, 7)).toEqual([1875, 625]);
    expect(lavender!.lines[0]!.year).toBeCloseTo(2500);
    expect(violas!.lines[0]).toMatchObject({ year: 2500, months: null, week: null });
  });

  it("leaves out backups and cancelled plantings, and shares a row with plantings that are not printed", () => {
    expect(table([row({ crop_name: "Radish (backup if no peas)" }), row({ status: "cancelled" })]).crops).toEqual([]);
    const printed = row();
    expect(table([printed], new Map(), [printed, row({ crop_name: "Other" })]).crops[0]!.lines[0]!.year).toBeCloseTo(150);
  });

  it("uses a crop's own yield per foot when it has one", () => {
    const own = new Map([["i1", { yield_per_row_ft: 2, yield_unit: "lbs", harvest_window_days: 30 }]]);
    expect(table([row({ item_id: "i1" })], own).crops[0]!.lines.map((l) => [l.what, Math.round(l.year)])).toEqual([["LBS", 50]]);
  });

  it("names the crops in the rows it could not count, but not trays", () => {
    const t = table([row({ crop_name: "Mystery" }), row({ harvest_start: null, crop_name: "Radish" }), row({ crop_name: "Tray crop", location_quadrant: null, location_rows: null })]);
    expect(t.uncounted).toEqual(["Mystery", "Radish"]);
    expect(yieldTableNotes(t).at(-1)).toContain("Mystery, Radish");
  });

  it("leaves out a crop whose rule is off, without naming it as not counted", () => {
    const rules = RULES.map((r) => (r.crop[0] === "radish" ? { ...r, off: true } : r));
    const rows = [row(), row({ crop_name: "Bean" })];
    const numbers = { rules, crops: new Map<string, CropYieldNumbers>(), layout: DEFAULT_FIELD_LAYOUT, all: rows };
    const t = yieldTable(rows, { ...numbers, year: 2027 });
    expect(t.crops.map((c) => c.crop)).toEqual(["Bean"]);
    expect(t.uncounted).toEqual([]);
    expect(Array.from(plantingYields(rows, numbers).keys())).toEqual([rows[1]!.id]);
  });
});

it("writes amounts to two figures", () => {
  expect([0, 0.4, 2.66, 14.2, 1455].map(yieldCell)).toEqual(["–", "<1", "2.7", "14", "1,500"]);
});

it("drops a rule whose months do not read", () => {
  const rule = { crop: ["a"], what: "x", gives: "yearly", per: "foot", rate: [2, 1, 3] };
  const parse = (months: unknown) => parseYieldRules(JSON.stringify([{ ...rule, months }])).length;
  expect([parse({ "6": 2 }), parse({ "13": 2 }), parse({}), parse([1])]).toEqual([1, 0, 0, 0]);
});
