import { describe, expect, it } from "vitest";
import { cleanAnswers, decisionGroups, decisionName, decisionNotes, parseDecisions, parseSplitCrops } from "@/lib/meeting/crop-decisions";
import { DEFAULT_FIELD_LAYOUT, yieldTable, type PlantingRow, type YieldRule } from "@/lib/planting-calendar";

const RULES: YieldRule[] = [
  { crop: ["radish"], what: "radishes", gives: "once", per: "foot", rate: [12, 6, 18] },
  { crop: ["lavender"], what: "stems", gives: "yearly", per: "foot", rate: [100, 50, 200] },
];
let n = 0;
const row = (over: Partial<PlantingRow> = {}): PlantingRow => ({
  id: `p${++n}`, crop_name: "Radish", variety: null, category: null, item_id: null, status: "planned", planting_stock: null,
  sow_date: "2027-03-01", transplant_date: null, harvest_start: "2027-05-12", harvest_end: null, termination_date: "2027-06-20",
  days_to_maturity: null, quantity: null, quantity_unit: null, location: null, location_place: "farm",
  location_quadrant: 1, location_rows: "4", notes: null, ...over,
});
const table = (rows: PlantingRow[], split = new Set<string>()) =>
  yieldTable(rows, { rules: RULES, crops: new Map(), layout: DEFAULT_FIELD_LAYOUT, all: rows, year: 2027, nameOf: (p) => decisionName(p, split), withBackups: true });

describe("decisionGroups", () => {
  it("lists a crop in each season it is picked, with that season's week and months", () => {
    // 300 radishes over 40 days: 20 in May, 20 in June.
    const groups = decisionGroups(table([row()]));
    expect(groups.map((g) => g.key)).toEqual(["spring", "summer"]);
    const line = groups[0]!.crops[0]!.lines[0]!;
    expect(line.months!.map(Math.round)).toEqual([0, 0, 150]);
    expect(line.week).toBeCloseTo(52.5);
    expect(line.year).toBeCloseTo(300);
  });

  it("puts January, February and December in winter", () => {
    const [winter] = decisionGroups(table([row({ sow_date: "2027-01-01", harvest_start: "2027-01-10", termination_date: "2027-02-08" })]));
    expect(winter!.key).toBe("winter");
    expect(winter!.crops[0]!.lines[0]!.months!.map(Math.round)).toEqual([220, 80, 0]);
  });

  it("keeps a few days over the edge out of the next season, and a short crop in its main one", () => {
    expect(decisionGroups(table([row({ termination_date: "2027-06-05" })])).map((g) => g.key)).toEqual(["spring"]);
    expect(decisionGroups(table([row({ harvest_start: "2027-05-28", termination_date: "2027-06-06" })])).map((g) => g.key)).toEqual(["summer"]);
  });

  it("decides a split crop by variety, and shows backups", () => {
    const split = parseSplitCrops('["radish"]');
    const rows = [row({ variety: "Red" }), row({ variety: "White", location_rows: "5" }), row({ crop_name: "Radish (backup if no Red)", location_rows: "6" })];
    expect(decisionGroups(table(rows, split))[0]!.crops.map((c) => c.crop)).toEqual(["Radish (backup if no Red)", "Radish, Red", "Radish, White"]);
    expect(decisionGroups(table(rows))[0]!.crops.map((c) => c.crop)).toEqual(["Radish", "Radish (backup if no Red)"]);
  });

  it("drops the “and” when the line it followed is not picked that season", () => {
    const line = (what: string, month: number) => {
      const only = (n: number) => Array.from({ length: 12 }, (_, m) => (m === month ? n : 0));
      return { what, year: 30, months: only(30), days: only(30), week: 7 };
    };
    const groups = decisionGroups({ crops: [{ crop: "Herb", lines: [line("quarts", 3), line("and flower heads", 6)] }], uncounted: [], leftOut: [] });
    expect(groups.map((g) => g.crops[0]!.lines.map((l) => l.what))).toEqual([["quarts"], ["flower heads"]]);
  });

  it("still asks about crops whose yield or months are not known", () => {
    const t = table([row({ crop_name: "Mystery" }), row({ crop_name: "Lavender", location_rows: "5" }), row(), row({ harvest_start: null, termination_date: "2027-05-01" })]);
    const last = decisionGroups(t).at(-1)!;
    expect(last.key).toBe("unknown");
    expect(last.crops.map((c) => [c.crop, c.lines.length])).toEqual([["Lavender", 1], ["Mystery", 0]]);
    expect(decisionNotes(t).at(-1)).toContain(": Radish.");
  });
});

it("still asks about a crop whose estimate is switched off", () => {
  const rows = [row()];
  const t = yieldTable(rows, { rules: [{ ...RULES[0]!, off: true }], crops: new Map(), layout: DEFAULT_FIELD_LAYOUT, all: rows, year: 2027 });
  expect(t.uncounted).toEqual([]);
  expect(decisionGroups(t).map((g) => [g.key, g.crops.map((c) => c.crop)])).toEqual([["unknown", ["Radish"]]]);
});

describe("answers", () => {
  it("takes yes and no only", () => {
    expect(cleanAnswers({ "fall:radish": "yes" })).toEqual({ "fall:radish": "yes" });
    for (const bad of [null, [], { a: "maybe" }, { ["x".repeat(201)]: "no" }]) expect(cleanAnswers(bad)).toBeNull();
  });
  it("throws on a damaged value rather than read it as empty", () => {
    expect(parseDecisions(null)).toEqual({});
    expect(parseDecisions('{"2027":{"a":"no"}}')).toEqual({ "2027": { a: "no" } });
    for (const bad of ["{oops", "[]", '{"2027":{"a":1}}', '{"x":{}}']) expect(() => parseDecisions(bad)).toThrow();
  });
  it("splits nothing when the list cannot be read", () => {
    expect(parseSplitCrops("{oops").size).toBe(0);
    expect(parseSplitCrops(null).size).toBe(0);
  });
});
