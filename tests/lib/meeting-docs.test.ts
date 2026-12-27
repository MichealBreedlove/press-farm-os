import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CalendarSheets } from "@/components/meeting/CalendarSheets";
import { YieldSheets } from "@/components/meeting/YieldSheets";
import { buildLaneGroups, DEFAULT_FIELD_LAYOUT, parseYieldRules, plantingYields, rowsByQuadrant, YIELD_WARNING, yieldTable, type GreenhouseRule, type PlantingRow } from "@/lib/planting-calendar";
import { calendarPages, dateTexts, defaultYear, LANES_HEIGHT, type SheetBar } from "@/lib/meeting/calendar-sheet";
import { MEETING_DOCS, parseSheetKeys, printHref } from "@/lib/meeting/docs";
import { farmMap, inGround, overviewLines, summerDay } from "@/lib/meeting/farm-map";
import { parseLeaveOff, splitLeftOff } from "@/lib/meeting/leave-off";
import { boxFeet, planterMap } from "@/lib/meeting/planter-map";
import { fitText, textWidth, wrapText } from "@/lib/meeting/text";

let n = 0;
const planting = (over: Partial<PlantingRow>): PlantingRow => ({
  id: `p${++n}`, crop_name: "Crop", variety: null, category: null, item_id: null, status: "growing", planting_stock: null,
  sow_date: "2027-02-10", transplant_date: null, harvest_start: null, harvest_end: null, termination_date: null, days_to_maturity: null,
  quantity: null, quantity_unit: null, location: null, location_place: "farm", location_quadrant: 1, location_rows: "1", notes: null, ...over,
});

describe("meeting documents list", () => {
  it("points every document at a page that exists", () => {
    for (const doc of MEETING_DOCS) expect(existsSync(`src/app${doc.href.split("?")[0]}/page.tsx`), doc.key).toBe(true);
  });
  it("adds print=1 with or without a query", () => {
    expect(printHref("/a")).toBe("/a?print=1");
    expect(printHref("/a?doc=b")).toBe("/a?doc=b&print=1");
  });
  it("keeps known sheets only, once, in page order", () => {
    expect(parseSheetKeys("planting-calendar,nope,farm-map,farm-map")).toEqual(["farm-map", "planting-calendar"]);
    expect(parseSheetKeys(undefined)).toEqual([]);
  });
});

describe("crops left off", () => {
  it("matches crop, variety and place, ignoring case and accents", () => {
    const words = parseLeaveOff(" Dragée, corn\n,");
    const rows = [planting({ crop_name: "Lettuce", variety: "DRAGEE Red" }), planting({ crop_name: "Sweet Corn" }), planting({ crop_name: "Radish", notes: "after corn" })];
    const { shown, leftOff } = splitLeftOff(rows, words);
    expect(leftOff).toHaveLength(2);
    expect(shown.map((p) => p.crop_name)).toEqual(["Radish"]);
  });
  it("keeps a crop named with a minus", () => {
    const rows = [planting({ crop_name: "Tomato" }), planting({ crop_name: "Tomato", variety: "Cherry Red" })];
    expect(splitLeftOff(rows, parseLeaveOff("tomato, -cherry")).leftOff.map((p) => p.variety)).toEqual([null]);
    expect(splitLeftOff(rows, parseLeaveOff("-cherry")).leftOff).toEqual([]);
  });
  it("leaves nothing off when the list is empty", () => {
    expect(splitLeftOff([planting({})], parseLeaveOff(null)).leftOff).toEqual([]);
  });
});

describe("farm map", () => {
  it("counts only what is recorded as in the ground", () => {
    expect(inGround(planting({ status: "planned" }))).toBe(false);
    expect(inGround(planting({ status: "planted" }))).toBe(true);
    expect(inGround(planting({ status: "planted", transplant_date: "2027-03-01" }))).toBe(false);
    expect(inGround(planting({ status: "terminated" }))).toBe(false);
  });
  it("draws every row from the back, with landmarks, named ground and hidden rows", () => {
    const map = farmMap(
      [planting({ crop_name: "Cauliflower", variety: "Romanetto", location_rows: "2-3" }), planting({ crop_name: "Fava", location_quadrant: 3, location_rows: "Corn Field" })],
      [planting({ crop_name: "Secret", location_rows: "4" })],
      DEFAULT_FIELD_LAYOUT,
    );
    const q1 = map[0]!;
    expect(q1.lines.filter((l) => l.kind === "row").map((l) => l.kind === "row" && l.row)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(JSON.stringify(map)).not.toContain("Secret");
    const short = overviewLines(q1.lines);
    expect(short).toContainEqual({ rows: "2–3", text: "Romanetto Cauliflower" });
    expect(short).toContainEqual({ rows: "4", text: "Not listed" });
    expect(short).toContainEqual({ rows: "10–11", text: "Bean trellis (dormant)" });
    expect(short.filter((l) => l.rows === null)).toHaveLength(4);
    expect(map[2]!.lines[0]).toMatchObject({ kind: "landmark", short: "Corn Field: Fava" });
  });
  it("draws the plan for a day ahead, with planned plantings named", () => {
    const planned = { status: "planned" as const, location_rows: "4" };
    const rows = [
      planting({ crop_name: "Kale", location_rows: "4", termination_date: "2027-05-31" }),
      planting({ ...planned, crop_name: "Tomato", variety: "Sun Gold", sow_date: "2027-05-10", transplant_date: "2027-06-01", termination_date: "2027-10-31" }),
      planting({ ...planned, crop_name: "Beet", sow_date: "2027-07-11", transplant_date: "2027-08-01", termination_date: "2027-10-31" }),
    ];
    const row4 = (day?: string) => farmMap(rows, [], DEFAULT_FIELD_LAYOUT, day)[0]!.lines.find((l) => l.kind === "row" && l.row === 4);
    expect(row4()).toMatchObject({ text: "Kale" });
    expect(row4("2027-07-20")).toMatchObject({ text: "Sun Gold Tomato" });
    expect(summerDay("2026-12-27")).toBe("2027-07-20");
    expect(summerDay("2027-07-20")).toBe("2027-07-20");
  });
  it("prints the Corn Field's rows on one line", () => {
    const fava = planting({ crop_name: "Fava", location_quadrant: 3, location_rows: "Corn Field 1-3" });
    expect(farmMap([fava], [], DEFAULT_FIELD_LAYOUT)[2]!.lines[0]).toMatchObject({
      kind: "landmark",
      short: "Corn Field: Fava (rows 1–3) + empty (rows 4–8)",
    });
  });
  it("never prints the place name of a hidden planting", () => {
    const map = farmMap([], [planting({ crop_name: "Secret", location_rows: "Secret patch" })], DEFAULT_FIELD_LAYOUT);
    expect(JSON.stringify(map)).not.toMatch(/secret/i);
  });
});

describe("planter map", () => {
  it("reads box lengths", () => {
    expect(boxFeet(`6-ft · 23.5" × 68"`)).toBe(6);
    expect(boxFeet(`Long · 2'6" × 12'`)).toBe(12);
    expect(boxFeet(`Half-long · 2'6" × 6'`)).toBe(6);
    expect(boxFeet(`Square · 2'6"`)).toBe(2.5);
  });
  it("puts boxes where they stand and never drops one", () => {
    const box = (name: string, location = "") => ({ name, location, size: null, sort_order: null, plantings: [] });
    const map = planterMap([box("ST10", "East fence"), box("ST9", "West fence"), box("G2"), box("U3"), box("P1"), box("G7")]);
    expect(map.west.map((b) => b.name)).toEqual(["ST9"]);
    expect(map.east.map((b) => b.name)).toEqual(["ST10"]);
    expect(map.other.map((b) => b.name)).toEqual(["G7", "P1"]);
  });
  it("lists perennials first and marks the box", () => {
    const [box] = planterMap([{ name: "U1", location: null, size: null, sort_order: 1, plantings: [{ name: "Borage", lifecycle: "annual" }, { name: "Salt Bush", lifecycle: "perennial_evergreen" }] }]).understudy;
    expect(box).toMatchObject({ crops: ["Salt Bush", "Borage"], perennial: true });
  });
});

describe("planting calendar sheets", () => {
  it("shows next year from December", () => {
    expect(defaultYear("2026-12-26")).toBe(2027);
    expect(defaultYear("2027-01-02")).toBe(2027);
    expect(defaultYear("2027-11-30")).toBe(2027);
  });
  it("says when dates are estimates, and prints no placeholder dates", () => {
    const p = { sow_date: "2026-11-23", harvest_start: "2027-01-10", harvest_end: "2027-02-01" };
    expect(dateTexts(planting(p), 2027)).toEqual(["sow Nov 23 ’26 · pick Jan 10–Feb 1", "Nov 23 ’26–Feb 1"]);
    expect(dateTexts(planting({ ...p, notes: "ESTIMATED DATES, not recorded" }), 2027)[1]).toBe("est. Nov 23 ’26–Feb 1");
    expect(dateTexts(planting({ ...p, notes: "PLACEHOLDER DATES" }), 2027)).toEqual([]);
    expect(dateTexts(planting({}), 2027)).toEqual(["sow Feb 10", "from Feb 10"]);
  });
  it("keeps every row, empty ones too, and leaves out other years and cancelled plantings", () => {
    const pages = calendarPages([planting({ crop_name: "Old", sow_date: "2025-01-01", termination_date: "2025-03-01" }), planting({ crop_name: "Gone", status: "cancelled" }), planting({ crop_name: "Peas" })], DEFAULT_FIELD_LAYOUT, 2027);
    expect(pages.map((p) => p.lanes.length)).toEqual([12, 12, 13, 18]);
    expect(pages[0]!.lanes[0]!.tracks.flat().map((b) => b.name)).toEqual(["Peas"]);
  });
  it("gives every Corn Field row its own numbered line", () => {
    const pages = calendarPages([planting({ location_quadrant: 3, location_rows: "Corn Field 1-3" })], DEFAULT_FIELD_LAYOUT, 2027);
    const corn = pages.flatMap((p) => p.lanes).filter((l) => l.label.startsWith("Corn Field"));
    expect(corn.map((l) => [l.label, l.tracks.flat().length])).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((r) => [`Corn Field ${r}`, r <= 3 ? 1 : 0]));
  });

  it("draws the same plantings in the same rows as the calendar on screen", () => {
    const rows = [
      planting({ location_rows: "1-2", termination_date: "2027-05-31" }),
      planting({ location_rows: "2", sow_date: "2027-06-01", termination_date: "2027-10-31" }),
      planting({ location_quadrant: 3, location_rows: "Corn Field 4-8" }),
      planting({ location_quadrant: 4, location_rows: "18", sow_date: "2026-10-01", termination_date: "2027-01-05" }),
      planting({ location_place: "greenhouse", location_quadrant: null, location_rows: null }),
      planting({ location_quadrant: null, location_rows: null, location: "Garlic field" }),
    ];
    const placed = (list: { key: string; ids: string[] }[]) => list.flatMap((l) => l.ids.map((id) => `${l.key} ${id}`)).sort();
    const screen = buildLaneGroups(rows, rowsByQuadrant(DEFAULT_FIELD_LAYOUT)).flatMap((g) => g.lanes.map((l) => ({ key: l.key, ids: l.plantingIds })));
    const paper = calendarPages(rows, DEFAULT_FIELD_LAYOUT, 2027).flatMap((p) => p.lanes.map((l) => ({ key: l.key, ids: l.tracks.flat().map((b) => b.id) })));
    expect(placed(paper)).toEqual(placed(screen));
  });

  it("splits a crowded page without losing a planting or running off the paper", () => {
    const many = Array.from({ length: 80 }, (_, i) => planting({ crop_name: `C${i}`, location_quadrant: null, location_rows: null, location_place: "greenhouse" }));
    const pages = calendarPages(many, DEFAULT_FIELD_LAYOUT, 2027).filter((p) => p.key.startsWith("rest"));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap((p) => p.lanes.flatMap((l) => l.tracks.flat()))).toHaveLength(80);
    for (const p of pages) expect(p.lanes.reduce((s, l) => s + l.tracks.length, 0) * p.trackHeight).toBeLessThanOrEqual(LANES_HEIGHT + 0.01);
  });
  it("prints the greenhouse starts once, with what to sow", () => {
    const rules: GreenhouseRule[] = [{ crop: ["tomato"], cells: 50, extra: 0.25, days: [42, 63], pots: { inch: 4, day: 28, over: 45 } }];
    const tomato = planting({ crop_name: "Tomatoes", status: "planned", quantity: 54, quantity_unit: "plants", sow_date: "2027-01-11", transplant_date: "2027-03-15" });
    const row = planting({ crop_name: "Broccoli", status: "planned", location_rows: "2", sow_date: "2026-11-22", transplant_date: "2027-01-14" });
    const trays = { location_place: "greenhouse", location_quadrant: null, location_rows: null, status: "planted", sow_date: "2026-11-22", quantity: 6, quantity_unit: "trays" } as const;
    const rows = [tomato, row, planting({ ...trays, crop_name: "Broccoli", transplant_date: "2026-12-20" }), planting({ ...trays, crop_name: "Loose" })];
    const pages = calendarPages(rows, DEFAULT_FIELD_LAYOUT, 2027, undefined, rules);
    const page = pages.find((p) => p.starts)!;
    // Their words would meet, so they take a thin line each.
    const [[broccoli], [tomatoes]] = page.lanes[0]!.tracks as [SheetBar[], SheetBar[]];
    expect(page.trackHeight).toBeLessThan(14);
    expect(broccoli).toMatchObject({ name: "Broccoli", planned: false, dates: ["sow Nov 22 ’26 · out Jan 14", "Nov 22 ’26–Jan 14"] });
    expect(tomatoes).toMatchObject({ name: "Tomatoes", planned: true, yields: ["sow 68"], dates: ["sow Jan 11 · pots Feb 8 · out Mar 15", "sow Jan 11 · out Mar 15", "Jan 11–Mar 15"] });
    // Trays with no planting-out date are still on paper.
    expect(pages.filter((p) => p.key.startsWith("rest")).flatMap((p) => p.lanes.flatMap((l) => l.tracks.flat().map((b) => b.name)))).toEqual(["Loose"]);
  });
  it("lets a bar's words run only to the next bar", () => {
    const pages = calendarPages([planting({ termination_date: "2027-03-01" }), planting({ sow_date: "2027-07-01" })], DEFAULT_FIELD_LAYOUT, 2027);
    const [first, second] = pages[0]!.lanes[0]!.tracks[0]!;
    expect(first!.room).toBe(second!.left);
    expect(second!.room).toBe(1);
  });
});

describe("yields on the printed calendar", () => {
  const rules = parseYieldRules(JSON.stringify([
    { crop: ["pea"], what: "pods", gives: "once", per: "foot", rate: [10, 5, 20], also: { what: "tendrils", gives: "once", per: "foot", rate: [2, 1, 4] } },
  ]));

  it("carries the calendar's own words, with a shorter form for a small bar", () => {
    const peas = planting({ crop_name: "Peas", location_rows: "1-2" });
    const other = planting({ crop_name: "Mystery", location_rows: "3" });
    const yields = plantingYields([peas, other], { rules, crops: new Map(), layout: DEFAULT_FIELD_LAYOUT, all: [peas, other] });
    const bars = calendarPages([peas, other], DEFAULT_FIELD_LAYOUT, 2027, yields).flatMap((p) => p.lanes.flatMap((l) => l.tracks.flat()));
    expect(bars.map((b) => [b.name, b.yields[0], b.yields.at(-1)])).toEqual([
      ["Peas", "≈ 250 pods + 50 tendrils a row × 2 rows", "≈ 250 pods a row"],
      ["Peas", "≈ 250 pods + 50 tendrils a row × 2 rows", "≈ 250 pods a row"],
      ["Mystery", undefined, undefined],
    ]);
  });

  it("prints the warning on every calendar and yield page", () => {
    const peas = planting({ crop_name: "Peas", harvest_start: "2027-04-01", harvest_end: "2027-04-30" });
    const numbers = { rules, crops: new Map(), layout: DEFAULT_FIELD_LAYOUT, all: [peas] };
    const pages = calendarPages([peas], DEFAULT_FIELD_LAYOUT, 2027, plantingYields([peas], numbers));
    const count = (el: ReactElement) => renderToStaticMarkup(el).split(YIELD_WARNING).length - 1;
    expect(count(createElement("div", null, CalendarSheets({ pages, year: 2027, asOf: "" })))).toBe(pages.length);
    expect(count(createElement("div", null, YieldSheets({ table: yieldTable([peas], { ...numbers, year: 2027 }), year: 2027, asOf: "" })))).toBe(1);
  });
});

describe("text fitting", () => {
  it("shrinks, then shortens", () => {
    expect(fitText("Radish", 200, 9, 5)).toEqual({ text: "Radish", size: 9 });
    const t = fitText("A very long crop name indeed", 40, 9, 5);
    expect(t.text.endsWith("…")).toBe(true);
    expect(textWidth(t.text, t.size)).toBeLessThanOrEqual(40);
    expect(wrapText("Lemon Verbena (tree)", 40, 9)).toEqual(["Lemon", "Verbena", "(tree)"]);
  });
});
