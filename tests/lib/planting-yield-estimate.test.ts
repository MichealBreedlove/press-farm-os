import { describe, it, expect } from "vitest";
import { DEFAULT_FIELD_LAYOUT, estimateYield, parseYieldRules, roughNumber, rowShare, yieldText } from "@/lib/planting-calendar";
import type { PlantingRow, YieldRule } from "@/lib/planting-calendar";

const LAYOUT = DEFAULT_FIELD_LAYOUT; // Q1 and Q3 rows are 25 ft, Q2 and Q4 28 ft

const RULES: YieldRule[] = [
  { crop: ["radish flower"], what: "flowers", gives: "weekly", per: "foot", rate: [10, 5, 20], firstPickDays: 28 },
  { crop: ["radish"], what: "radishes", gives: "once", per: "foot", rate: [20, 10, 30] },
  { crop: ["tomato"], variety: ["cherry"], what: "lb", gives: "once", per: "plant", rate: [8, 5, 12] },
  {
    crop: ["bean"], what: "flowers", gives: "weekly", per: "plant", rate: [20, 10, 30], plantsPerFoot: 0.5, maxWeeks: 10,
    also: { what: "pods", gives: "once", per: "plant", rate: [5, 3, 8] },
  },
  { crop: ["lavender"], what: "stems", gives: "yearly", per: "foot", rate: [100, 50, 200] },
];

const row = (over: Partial<PlantingRow> = {}): PlantingRow => ({
  id: "p1", crop_name: "Radish", variety: null, category: null, item_id: null, status: "planned", planting_stock: null,
  sow_date: "2027-03-01", transplant_date: null, harvest_start: "2027-04-01", harvest_end: null, termination_date: "2027-04-14",
  days_to_maturity: null, quantity: 1, quantity_unit: "rows", location: null, location_place: "farm",
  location_quadrant: 1, location_rows: "4", notes: null, ...over,
});
const est = (over: Partial<PlantingRow> = {}) => estimateYield(row(over), RULES, LAYOUT);

describe("estimateYield", () => {
  it("counts a one-time harvest from the feet of row", () => {
    expect(est()).toMatchObject({ total: 500, low: 250, high: 750, perWeek: null, feet: 25 });
    expect(est({ location_rows: "4-5" })?.total).toBe(1000);
    expect(est({ bed_feet: 15 })?.total).toBe(300);
  });

  it("gives an extra-wide row twice a normal row's planting, unless the plants are counted", () => {
    const normal = est({ location_quadrant: 4, location_rows: "4" })!;
    const wide = { location_quadrant: 4, location_rows: "5" };
    expect(est(wide)).toMatchObject({ total: normal.total * 2, feet: 28, lineFactor: 2 });
    expect(est({ ...wide, crop_name: "Cherry tomato", quantity: 10, quantity_unit: "plants" })?.total).toBe(80);
  });

  it("follows the picking dates for a crop picked over and over", () => {
    const two = est({ crop_name: "Radish Flowers" });
    expect(two).toMatchObject({ total: 500, perWeek: 250, weeks: 2 });
    expect(est({ crop_name: "Radish Flowers", termination_date: "2027-04-28" })?.total).toBe(1000);
  });

  it("works out a first pick when none is entered, and gives none when it falls after the end", () => {
    const p = { crop_name: "Radish Flowers", harvest_start: null };
    expect(est({ ...p, termination_date: "2027-04-04" })?.weeks).toBe(1);
    expect(est({ ...p, termination_date: "2027-03-20" })).toBeNull();
  });

  it("uses the plants entered, else plants per foot, and stops at the crop's last good week", () => {
    const bean = { crop_name: "Beans", quantity: 12, quantity_unit: "plants", termination_date: "2027-10-31" };
    expect(est(bean)).toMatchObject({ plants: 12, weeks: 10, total: 2400, also: { total: 60, what: "pods" } });
    expect(est({ ...bean, quantity: 1, quantity_unit: "rows" })?.total).toBe(12.5 * 20 * 10);
  });

  it("names the plants beside leaves picked off them", () => {
    const leaves: YieldRule = { crop: ["lettuce"], what: "leaves", gives: "weekly", per: "plant", rate: [5, 2, 8], plantsPerFoot: 4, showPlants: true };
    expect(yieldText(estimateYield(row({ crop_name: "Lettuce" }), [leaves], LAYOUT)!)).toBe("≈ 1,000 leaves from 100 plants");
  });

  it("says one or the other when picking one costs the other, plus what comes with either", () => {
    const peas: YieldRule = {
      crop: ["pea"], what: "pods", gives: "once", per: "foot", rate: [40, 20, 60],
      or: { what: "flowers", gives: "once", per: "foot", rate: [60, 30, 100] },
      also: { what: "LG tendrils", gives: "once", per: "foot", rate: [0.2, 0.1, 0.4] },
    };
    const e = estimateYield(row({ crop_name: "Snap peas", location_rows: "4-5" }), [peas], LAYOUT)!;
    expect(e.or).toMatchObject({ total: 3000, low: 1500, high: 5000 });
    expect(yieldText(e)).toBe("≈ 1,000 pods or 1,500 flowers + 5 LG tendrils a row × 2 rows");
    expect(parseYieldRules(JSON.stringify([peas, { ...peas, or: { what: "flowers" } }]))).toEqual([peas]);
  });

  it("reads the Corn Field's rows and a yearly crop", () => {
    expect(est({ location_quadrant: 3, location_rows: "Corn Field 1-3" })?.total).toBe(1500);
    expect(yieldText(est({ location_rows: "4-5" })!)).toBe("≈ 500 radishes a row × 2 rows");
    expect(yieldText(est({ crop_name: "Lavender" })!)).toBe("≈ 2,500 stems a year");
  });

  it("gives nothing without a rule, a matching variety, a row, or for a cancelled planting", () => {
    expect(est({ crop_name: "Leeks" })).toBeNull();
    expect(est({ crop_name: "Tomatoes", variety: "Beefsteak", quantity: 5, quantity_unit: "plants" })).toBeNull();
    expect(est({ location_quadrant: null, location_rows: null })).toBeNull();
    expect(est({ status: "cancelled" })).toBeNull();
  });
});

describe("rowShare", () => {
  it("splits a row between crops put in together, but not with a backup or a later sowing", () => {
    const a = row({ id: "a" });
    const b = row({ id: "b", crop_name: "Kale" });
    const backup = row({ id: "c", crop_name: "Shiso (backup if no basil)" });
    const later = row({ id: "d", sow_date: "2027-04-15", harvest_start: null, termination_date: null });
    expect(rowShare(a, [a, b, backup, later])).toBe(2);
    expect(rowShare(a, [a, backup, later])).toBe(1);
    expect(rowShare(backup, [a, b, backup])).toBe(1);
    expect(estimateYield(a, RULES, LAYOUT, 2)?.total).toBe(250);
  });
});

describe("parseYieldRules", () => {
  it("keeps the rules that read and drops the rest", () => {
    expect(parseYieldRules(JSON.stringify([...RULES, { crop: [], what: "x" }, null, { ...RULES[1], rate: [1, 2] }]))).toEqual(RULES);
    expect(parseYieldRules("nonsense")).toEqual([]);
    expect(parseYieldRules(null)).toEqual([]);
  });
});

describe("roughNumber", () => {
  it("keeps two figures", () => {
    expect([0.4, 7.4, 84, 1455, 16133].map(roughNumber)).toEqual(["under 1", "7", "84", "1,500", "16,000"]);
  });
});
