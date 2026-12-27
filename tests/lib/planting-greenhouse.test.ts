import { describe, expect, it } from "vitest";
import { DEFAULT_FIELD_LAYOUT, greenhouseBatches, greenhouseWeeks, packStarts, parseGreenhouseRacks, parseGreenhouseRules, potsPerSpace, rackSpaces, startLabel, traysToSow } from "@/lib/planting-calendar";
import type { GreenhouseRule, PlantingRow } from "@/lib/planting-calendar";

const RULES: GreenhouseRule[] = [
  { crop: ["tomato"], cells: 50, extra: 0.25, days: [42, 63], pots: { inch: 4, day: 28, over: 45 } },
  { crop: ["broccoli"], cells: 72, extra: 0.25, days: [28, 63], pots: { inch: 4, day: 28, over: 50, outside: true } },
  { crop: ["mustard"], cells: 128, extra: 0.25, days: [21, 35], plantsPerFoot: 4 },
  { crop: ["lettuce"], cells: 128, extra: 0.25, days: [21, 45] },
];
const row = (over: Partial<PlantingRow>): PlantingRow => ({
  id: "p", crop_name: "Tomatoes", variety: "Sun Gold", category: null, item_id: null, status: "planned", planting_stock: null,
  sow_date: "2027-01-11", transplant_date: "2027-03-15", harvest_start: null, harvest_end: null, termination_date: null,
  days_to_maturity: null, quantity: 54, quantity_unit: "plants", location: null, location_place: "farm",
  location_quadrant: 4, location_rows: "8-10", notes: null, ...over,
});
const batches = (...rows: PlantingRow[]) => greenhouseBatches(rows, RULES, DEFAULT_FIELD_LAYOUT);

describe("greenhouseBatches", () => {
  it("adds the extra, the pots and the weeks inside", () => {
    expect(batches(row({}))[0]).toMatchObject({
      sow: "2027-01-11", out: "2027-03-15", days: 63, plants: 54, sowCells: 68, timing: null, started: false,
      pots: { date: "2027-02-08", inch: 4, count: 60, outside: false }, where: ["Q4 R8-10"],
    });
  });

  it("follows the planting when its dates move", () => {
    const b = batches(row({ sow_date: "2027-01-18", transplant_date: "2027-03-29" }))[0]!;
    expect(b).toMatchObject({ days: 70, timing: "long" });
    expect(b.pots?.date).toBe("2027-02-15");
  });

  it("joins the same sowing in two rows, and leaves out direct-sown, cancelled and pulled crops", () => {
    const list = batches(
      row({ id: "a", quantity: 12 }), row({ id: "b", quantity: 12, location_rows: "11" }),
      row({ id: "c", transplant_date: null }), row({ id: "d", status: "cancelled" }), row({ id: "e", status: "terminated" }),
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ plantingIds: ["a", "b"], plants: 24, sowCells: 30 });
  });

  it("works plants out from feet of row when none are counted, shared between crops in one row", () => {
    const m = { crop_name: "Mustard", quantity: 1, quantity_unit: "rows", location_quadrant: 1, location_rows: "4" };
    expect(batches(row(m))[0]!.plants).toBe(100);
    expect(batches(row({ ...m, id: "a", variety: "Red" }), row({ ...m, id: "b", variety: "Green" })).map((b) => b.plants)).toEqual([50, 50]);
    expect(batches(row({ crop_name: "Okra", quantity: 1, quantity_unit: "rows" }))[0]).toMatchObject({ plants: null, sowCells: null, rule: null });
  });

  it("shows trays already standing in the greenhouse once, on the row they are going to", () => {
    const b = { crop_name: "Broccoli", sow_date: "2026-11-22" };
    const tray = { ...b, status: "planted", quantity: 3, quantity_unit: "trays", location_place: "greenhouse", location_quadrant: null, location_rows: null, transplant_date: "2026-12-20" };
    const list = batches(row({ ...b, id: "row", quantity: 33, transplant_date: "2027-01-14" }), row({ ...tray, id: "t1" }), row({ ...tray, id: "t2", variety: "De Cicco" }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ plantingIds: ["row"], traysNow: 6, started: true, out: "2027-01-14", pots: null });
    expect(batches(row({ ...tray, id: "t1" }))[0]).toMatchObject({ traysNow: 3, started: true });
  });
});

describe("a fixed number of spares", () => {
  it("is shared by the varieties sown on one day", () => {
    const rules = [{ ...RULES[0]!, extraCells: 50 }];
    const day = greenhouseBatches([row({}), row({ id: "b", variety: "New Girl" }), row({ id: "c", variety: "Currant" })], rules, DEFAULT_FIELD_LAYOUT);
    expect(day.map((b) => b.sowCells)).toEqual([71, 71, 71]);
    expect(traysToSow(day)).toEqual([{ cells: 50, sown: 213, trays: 5 }]);
  });
});

describe("room", () => {
  it("fills whole trays across the lots sown on one day", () => {
    const day = batches(row({}), row({ id: "b", variety: "New Girl" }), row({ id: "c", variety: "Currant" }));
    expect(traysToSow(day)).toEqual([{ cells: 50, sown: 204, trays: 5 }]);
  });

  const room = { lit: 5, dark: 1 };

  it("counts sprouting trays, then lit trays, then pots, and nothing after planting out", () => {
    const weeks = greenhouseWeeks(batches(row({})), "2027-01-13", room);
    expect(potsPerSpace(4)).toBe(12);
    expect(weeks[0]).toEqual({ start: "2027-01-11", lit: 0, dark: 2, over: 0, potsOutside: 0 });
    expect(weeks[1]).toMatchObject({ start: "2027-01-18", lit: 2, dark: 0 });
    expect(weeks.find((w) => w.start === "2027-02-08")).toMatchObject({ lit: 5, dark: 0, over: 0 });
    expect(weeks[weeks.length - 1]!.start).toBe("2027-03-08");
  });

  it("spills sprouting trays onto lit shelves, never growing trays onto dark ones, and adds the microgreens", () => {
    const over = (r: typeof room, others?: typeof room) => greenhouseWeeks(batches(row({})), "2027-01-13", r, others).filter((w) => w.over > 0).map((w) => w.start);
    expect(over({ lit: 5, dark: 0 })).toEqual([]);
    expect(over({ lit: 4, dark: 50 })).toEqual(["2027-02-08", "2027-02-15", "2027-02-22", "2027-03-01", "2027-03-08"]);
    expect(over(room, { lit: 4, dark: 1 })).toHaveLength(9);
    expect(over(room, { lit: 3, dark: 0 })).toHaveLength(5);
    // The number to grow fewer of.
    expect(greenhouseWeeks(batches(row({})), "2027-02-08", room, { lit: 3, dark: 0 })[0]!.over).toBe(3);
  });

  it("keeps pots that stand outside out of the greenhouse", () => {
    const b = batches(row({ crop_name: "Broccoli", quantity: 74, sow_date: "2027-08-08", transplant_date: "2027-10-10" }));
    expect(greenhouseWeeks(b, "2027-09-06", room)[0]).toEqual({ start: "2027-09-06", lit: 0, dark: 0, over: 0, potsOutside: 82 });
  });
});

describe("settings", () => {
  it("drops what does not read", () => {
    expect(parseGreenhouseRules(null)).toEqual([]);
    expect(parseGreenhouseRules("{")).toEqual([]);
    expect(parseGreenhouseRules(JSON.stringify([RULES[0], { crop: ["x"] }, null]))).toHaveLength(1);
  });

  it("reads the racks and adds up their shelves", () => {
    const racks = [4, 5, 3].map((trays) => ({ shelves: 5, dark: 1, trays }));
    expect(rackSpaces(parseGreenhouseRacks(JSON.stringify(racks)))).toEqual({ lit: 48, dark: 12, holding: 0, spare: 0 });
    const unlit = { shelves: 5, dark: 5, trays: 4 };
    const five = JSON.stringify([...racks, { ...unlit, use: "holding" }, { ...unlit, use: "spare" }]);
    expect(rackSpaces(parseGreenhouseRacks(five))).toEqual({ lit: 48, dark: 12, holding: 20, spare: 20 });
    for (const bad of [null, "", "26", "{", JSON.stringify([{ ...racks[0], trays: null }]), JSON.stringify([{ ...racks[0], dark: 6 }])]) expect(parseGreenhouseRacks(bad)).toEqual([]);
  });
});

describe("packStarts", () => {
  const year = { start: "2027-01-01", end: "2027-12-31" };
  const pea = (over: Partial<PlantingRow>) => row({ crop_name: "Snap peas", variety: null, ...over });

  it("puts starts of any crop on one line unless their bars or words meet", () => {
    const list = batches(
      row({ id: "a" }),
      pea({ id: "b", sow_date: "2027-04-10", transplant_date: "2027-05-01" }),
      row({ id: "old", sow_date: "2026-08-01", transplant_date: "2026-09-01" }),
    );
    expect(packStarts(list, year, () => 60)).toMatchObject({ count: 1, starts: [{ track: 0 }, { track: 0 }] });
    expect(packStarts(list, year, () => 100).count).toBe(2);
  });

  it("begins the words earlier when they would run off the end", () => {
    const list = batches(pea({ sow_date: "2027-12-10", transplant_date: "2028-01-10" }));
    expect(packStarts(list, year, () => 60).starts[0]!.wordsFrom).toBe("2027-11-02");
  });

  it("leaves remarks and very long varieties to the tap", () => {
    expect(startLabel({ crop: "Genovese Basil (Maybe - Tomato Water)", label: "Genovese Basil (Maybe - Tomato Water)" })).toBe("Genovese Basil");
    expect(startLabel({ crop: "Cauliflower", label: "Cauliflower · Romanetto, Fioretto & Murasaki, a third each" })).toBe("Cauliflower");
  });
});
