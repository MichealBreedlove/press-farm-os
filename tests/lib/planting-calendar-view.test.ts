import { describe, it, expect } from "vitest";
import {
  DEFAULT_FROST,
  NO_FILTER,
  activeFilterCount,
  amountLabel,
  barDateLabels,
  csvCell,
  frostFromSettings,
  frostSpans,
  hasKnownEnd,
  inFrost,
  isMonthDay,
  isoWeek,
  matchesFilter,
  nextFirstFrost,
  placeKey,
  placeOptions,
  planFromAnchor,
  plantingSegments,
  plantingsCsv,
  replan,
  shiftPlanting,
  sortPlantings,
  standing,
  timelineWindow,
  weekTicks,
  yearOptions,
} from "@/lib/planting-calendar";
import type { PlanDraft, PlantingFilter, PlantingRow } from "@/lib/planting-calendar";

function planting(over: Partial<PlantingRow> = {}): PlantingRow {
  return {
    id: "p1",
    crop_name: "Radish",
    variety: null,
    category: "fruit",
    item_id: null,
    status: "planned",
    planting_stock: "seeds",
    sow_date: null,
    transplant_date: null,
    harvest_start: null,
    harvest_end: null,
    termination_date: null,
    days_to_maturity: null,
    quantity: null,
    quantity_unit: null,
    location: null,
    location_place: null,
    location_quadrant: null,
    location_rows: null,
    notes: null,
    ...over,
  };
}

const TODAY = "2026-12-07";

describe("planFromAnchor", () => {
  const numbers = { trayDays: 28, daysToMaturity: 45, harvestDays: 30 };

  it("works a tray-started planting back from the first harvest the kitchen needs", () => {
    expect(planFromAnchor({ anchor: "harvest", date: "2027-03-15", transplant: true, ...numbers })).toEqual({
      sow_date: "2027-01-01",
      transplant_date: "2027-01-29",
      harvest_start: "2027-03-15",
      harvest_end: "2027-04-14",
    });
  });

  it("works a direct-seeded planting back from first harvest", () => {
    const d = planFromAnchor({ anchor: "harvest", date: "2027-03-15", transplant: false, ...numbers });
    expect(d.sow_date).toBe("2027-01-29");
    expect(d.transplant_date).toBeNull();
    expect(d.harvest_start).toBe("2027-03-15");
  });

  it("holds the transplant date and backs the tray sowing off it", () => {
    const d = planFromAnchor({ anchor: "transplant", date: "2027-02-01", transplant: true, ...numbers });
    expect(d.sow_date).toBe("2027-01-04");
    expect(d.transplant_date).toBe("2027-02-01");
    expect(d.harvest_start).toBe("2027-03-18");
  });

  it("reads a transplant anchor as the sow date when nothing is transplanted", () => {
    const d = planFromAnchor({ anchor: "transplant", date: "2027-02-01", transplant: false, ...numbers });
    expect(d.sow_date).toBe("2027-02-01");
    expect(d.transplant_date).toBeNull();
  });

  it("matches the forward plan when the anchor is the sow date", () => {
    const d = planFromAnchor({ anchor: "sow", date: "2027-01-01", transplant: true, ...numbers });
    expect(d).toEqual(planFromAnchor({ anchor: "harvest", date: d.harvest_start, transplant: true, ...numbers }));
  });
});

describe("replan with a held date", () => {
  const draft = (over: Partial<PlanDraft> = {}): PlanDraft => ({
    sow_date: "2027-01-01",
    transplant: true,
    trayDays: 28,
    daysToMaturity: 45,
    harvestDays: 30,
    transplant_date: "2027-01-29",
    harvest_start: "2027-03-15",
    harvest_end: "2027-04-14",
    anchor: "harvest",
    ...over,
  });

  it("moving the held harvest date moves sowing and transplant with it", () => {
    const next = replan(draft({ harvest_start: "2027-03-22" }), "harvest_start");
    expect(next.sow_date).toBe("2027-01-08");
    expect(next.transplant_date).toBe("2027-02-05");
    expect(next.harvest_end).toBe("2027-04-21");
    expect(next.daysToMaturity).toBe(45);
  });

  it("a longer time to maturity pulls the sowing earlier and leaves the harvest date alone", () => {
    const next = replan(draft({ daysToMaturity: 60 }), "daysToMaturity");
    expect(next.harvest_start).toBe("2027-03-15");
    expect(next.transplant_date).toBe("2027-01-14");
    expect(next.sow_date).toBe("2026-12-17");
  });

  it("moving the sow date by hand changes the tray days, not the harvest date", () => {
    const next = replan(draft({ sow_date: "2027-01-08" }), "sow_date");
    expect(next.trayDays).toBe(21);
    expect(next.sow_date).toBe("2027-01-08");
    expect(next.transplant_date).toBe("2027-01-29");
    expect(next.harvest_start).toBe("2027-03-15");
  });

  it("moving the transplant date by hand changes the days to maturity", () => {
    const next = replan(draft({ transplant_date: "2027-02-08" }), "transplant_date");
    expect(next.daysToMaturity).toBe(35);
    expect(next.harvest_start).toBe("2027-03-15");
    expect(next.sow_date).toBe("2027-01-11");
  });

  it("switching to direct seed keeps the harvest date and drops the transplant", () => {
    const next = replan(draft({ transplant: false }), "transplant");
    expect(next.transplant_date).toBeNull();
    expect(next.sow_date).toBe("2027-01-29");
    expect(next.harvest_start).toBe("2027-03-15");
  });

  it("changing the last harvest only changes how long the harvest lasts", () => {
    const next = replan(draft({ harvest_end: "2027-05-14" }), "harvest_end");
    expect(next.harvestDays).toBe(60);
    expect(next.sow_date).toBe("2027-01-01");
  });

  it("held on the transplant date, a new first harvest changes the days to maturity", () => {
    const next = replan(draft({ anchor: "transplant", harvest_start: "2027-04-01" }), "harvest_start");
    expect(next.daysToMaturity).toBe(62);
    expect(next.transplant_date).toBe("2027-01-29");
    expect(next.harvest_end).toBe("2027-05-01");
  });

  it("a transplant anchor on a direct-seeded draft works forward from the sow date", () => {
    const next = replan(draft({ anchor: "transplant", transplant: false, sow_date: "2027-02-01" }), "sow_date");
    expect(next.transplant_date).toBeNull();
    expect(next.harvest_start).toBe("2027-03-18");
  });

  it("does nothing until the held date exists", () => {
    const d = draft({ harvest_start: null });
    expect(replan(d, "daysToMaturity")).toEqual(d);
  });
});

describe("shiftPlanting", () => {
  it("moves every date it has and nothing else", () => {
    const p = planting({ sow_date: "2026-11-22", transplant_date: "2026-12-20", harvest_start: "2027-02-28", harvest_end: "2027-03-30" });
    expect(shiftPlanting(p, 7)).toEqual({
      sow_date: "2026-11-29",
      transplant_date: "2026-12-27",
      harvest_start: "2027-03-07",
      harvest_end: "2027-04-06",
    });
    expect(shiftPlanting(p, -7).sow_date).toBe("2026-11-15");
  });

  it("leaves a planting with no dates untouched", () => {
    expect(shiftPlanting(planting(), 7)).toEqual({});
  });
});

describe("week numbers", () => {
  it("follows ISO weeks", () => {
    expect(isoWeek("2026-12-07")).toBe(50);
    expect(isoWeek("2026-12-28")).toBe(53);
    expect(isoWeek("2027-01-03")).toBe(53);
    expect(isoWeek("2027-01-04")).toBe(1);
    expect(isoWeek("2025-12-29")).toBe(1);
  });

  it("ticks every Monday in the window", () => {
    const win = timelineWindow(2026, 12, 1);
    const ticks = weekTicks(win);
    expect(ticks.map((t) => t.date)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(ticks.map((t) => t.week)).toEqual([50, 51, 52, 53]);
    expect(ticks[0]!.at).toBeCloseTo(6 / 31);
  });

  it("starts on the first day when the window opens on a Monday", () => {
    expect(weekTicks(timelineWindow(2027, 2, 1))[0]!.date).toBe("2027-02-01");
  });

  it("keeps odd weeks when asked for every other one", () => {
    const ticks = weekTicks(timelineWindow(2027, 1, 2), 2);
    expect(ticks.map((t) => t.week)).toEqual([1, 3, 5, 7]);
  });

  it("keeps every fourth week under eighteen months, without a week 53 crowding week 1", () => {
    const ticks = weekTicks(timelineWindow(2026, 11, 18), 4);
    expect(ticks.slice(0, 5).map((t) => t.week)).toEqual([45, 49, 1, 5, 9]);
    expect(ticks[ticks.length - 1]!.date <= "2028-04-30").toBe(true);
  });
});

describe("barDateLabels", () => {
  const win = timelineWindow(2026, 11, 12);
  const p = planting({ sow_date: "2026-11-22", transplant_date: "2026-12-20", harvest_start: "2027-02-28", harvest_end: "2027-03-30" });

  it("prints the sow, transplant and first-harvest dates and the last day", () => {
    const labels = barDateLabels(plantingSegments(p), win);
    expect(labels.map((l) => `${l.align}:${l.date}`)).toEqual([
      "start:2026-11-22",
      "start:2026-12-20",
      "start:2027-02-28",
      "end:2027-03-30",
    ]);
    // The end label finishes at the bar's right edge, one day past its last day.
    expect(labels[3]!.at).toBeCloseTo((149 + 1) / 365, 5);
  });

  it("drops a label that would sit on the one before it", () => {
    const labels = barDateLabels(plantingSegments(p), win, 0.2);
    expect(labels.map((l) => l.date)).toEqual(["2026-11-22", "2027-02-28"]);
  });

  it("leaves out dates that are off the window", () => {
    const late = timelineWindow(2027, 1, 6);
    expect(barDateLabels(plantingSegments(p), late).map((l) => l.date)).toEqual(["2027-02-28", "2027-03-30"]);
  });

  it("returns nothing for a planting with no dates", () => {
    expect(barDateLabels([], win)).toEqual([]);
  });

  it("prints no last day for a bar that only ends where it is drawn", () => {
    const broccoli = planting({ sow_date: "2026-11-22", transplant_date: "2026-12-20" });
    expect(hasKnownEnd(broccoli)).toBe(false);
    expect(barDateLabels(plantingSegments(broccoli), win, 0.036, true).map((l) => l.date)).toEqual(["2026-11-22", "2026-12-20"]);
    expect(barDateLabels(plantingSegments(broccoli), win).map((l) => l.date)).toEqual(["2026-11-22", "2026-12-20", "2027-02-03"]);
  });

  it("knows when a planting says how it ends", () => {
    expect(hasKnownEnd(p)).toBe(true);
    expect(hasKnownEnd(planting({ sow_date: "2026-11-22", harvest_start: "2027-01-05" }))).toBe(false);
    expect(hasKnownEnd(planting({ sow_date: "2026-11-22", termination_date: "2027-01-05" }))).toBe(true);
  });
});

describe("amountLabel", () => {
  it("names the unit and drops the plural for one", () => {
    expect(amountLabel(6, "trays")).toBe("6 trays");
    expect(amountLabel(1, "rows")).toBe("1 row");
    expect(amountLabel(1, "row_ft")).toBe("1 row foot");
    expect(amountLabel(5, "row_ft")).toBe("5 row feet");
    expect(amountLabel(1, "sq_ft")).toBe("1 sq ft");
    expect(amountLabel(3, null)).toBe("3");
    expect(amountLabel(null, "rows")).toBeNull();
  });
});

describe("frost", () => {
  it("accepts real month-days only", () => {
    expect(isMonthDay("11-26")).toBe(true);
    expect(isMonthDay("02-30")).toBe(false);
    expect(isMonthDay("02-29")).toBe(false);
    expect(isMonthDay("1-5")).toBe(false);
    expect(isMonthDay(null)).toBe(false);
  });

  it("reads saved dates and falls back for anything missing or malformed", () => {
    expect(frostFromSettings(null)).toEqual(DEFAULT_FROST);
    expect(
      frostFromSettings([
        { key: "frost_first", value: "11-15" },
        { key: "frost_last", value: "not a date" },
      ]),
    ).toEqual({ first: "11-15", last: DEFAULT_FROST.last });
  });

  it("gives each winter that touches the window", () => {
    // Nov 2026 – Oct 2027: last winter ended before the window opens, next winter starts after it closes.
    expect(frostSpans(timelineWindow(2026, 11, 12), DEFAULT_FROST)).toEqual([{ start: "2026-11-26", end: "2027-03-03" }]);
    expect(frostSpans(timelineWindow(2027, 1, 12), DEFAULT_FROST)).toEqual([
      { start: "2026-11-26", end: "2027-03-03" },
      { start: "2027-11-26", end: "2028-03-03" },
    ]);
    expect(frostSpans(timelineWindow(2027, 4, 6), DEFAULT_FROST)).toEqual([]);
  });

  it("keeps a same-year frost season inside its year", () => {
    expect(frostSpans(timelineWindow(2027, 1, 12), { first: "06-01", last: "08-31" })).toEqual([
      { start: "2027-06-01", end: "2027-08-31" },
    ]);
  });

  it("knows whether a day is in the frost season", () => {
    expect(inFrost("2026-12-07", DEFAULT_FROST)).toBe(true);
    expect(inFrost("2027-03-03", DEFAULT_FROST)).toBe(true);
    expect(inFrost("2027-03-04", DEFAULT_FROST)).toBe(false);
    expect(inFrost("2027-07-04", DEFAULT_FROST)).toBe(false);
  });

  it("finds the first frost on or after a date", () => {
    expect(nextFirstFrost("2027-07-04", DEFAULT_FROST)).toBe("2027-11-26");
    expect(nextFirstFrost("2027-11-26", DEFAULT_FROST)).toBe("2027-11-26");
    expect(nextFirstFrost("2027-12-01", DEFAULT_FROST)).toBe("2028-11-26");
  });
});

describe("filters", () => {
  const radish = planting({
    id: "radish",
    status: "planted",
    sow_date: "2026-11-23",
    harvest_start: "2026-12-21",
    harvest_end: "2027-01-20",
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4-5",
  });
  const salanova = planting({
    id: "salanova",
    crop_name: "Lettuce",
    variety: "Salanova",
    category: "herbs",
    status: "planted",
    sow_date: "2026-11-22",
    transplant_date: "2026-12-05",
    harvest_start: "2027-01-19",
    harvest_end: "2027-02-18",
    location_place: "farm",
    location_quadrant: 3,
    location_rows: "5-6",
    notes: "Understudy salad kit",
  });
  const basil = planting({
    id: "basil",
    crop_name: "Basil",
    category: "herbs",
    status: "planned",
    sow_date: "2027-04-20",
    transplant_date: "2027-05-25",
    harvest_start: "2027-07-04",
    harvest_end: "2027-08-28",
    location_place: "greenhouse",
  });
  const all = [radish, salanova, basil];
  const pick = (f: Partial<PlantingFilter>) => all.filter((p) => matchesFilter(p, { ...NO_FILTER, ...f }, TODAY)).map((p) => p.id);

  it("lets everything through when nothing is set", () => {
    expect(pick({})).toEqual(["radish", "salanova", "basil"]);
    expect(activeFilterCount(NO_FILTER)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTER, query: " ", year: 2027, stage: "late" })).toBe(2);
  });

  it("searches crop, variety, place and notes, every word", () => {
    expect(pick({ query: "sala" })).toEqual(["salanova"]);
    expect(pick({ query: "quadrant 1" })).toEqual(["radish"]);
    expect(pick({ query: "salad kit" })).toEqual(["salanova"]);
    expect(pick({ query: "lettuce radish" })).toEqual([]);
  });

  it("filters by place and type", () => {
    expect(pick({ place: "q3" })).toEqual(["salanova"]);
    expect(pick({ place: "greenhouse" })).toEqual(["basil"]);
    expect(pick({ category: "herbs" })).toEqual(["salanova", "basil"]);
  });

  it("goes by what has been recorded for the stage", () => {
    expect(standing(radish)).toBe("growing");
    expect(standing(salanova)).toBe("tray");
    expect(standing(basil)).toBe("planned");
    expect(standing(planting({ status: "terminated" }))).toBe("done");
    expect(pick({ stage: "tray" })).toEqual(["salanova"]);
    expect(pick({ stage: "planned" })).toEqual(["basil"]);
  });

  it("finds plantings whose next step is overdue", () => {
    // Salanova's transplant was due Dec 5 and has not been marked done.
    expect(pick({ stage: "late" })).toEqual(["salanova"]);
  });

  it("keeps a year to plantings with a day in it", () => {
    expect(pick({ year: 2026 })).toEqual(["radish", "salanova"]);
    expect(pick({ year: 2027 })).toEqual(["radish", "salanova", "basil"]);
    expect(pick({ year: 2028 })).toEqual([]);
  });

  it("names where a planting is", () => {
    expect(placeKey(radish)).toBe("q1");
    expect(placeKey(basil)).toBe("greenhouse");
    expect(placeKey(planting({ location: "Garlic field" }))).toBe("other");
    expect(placeKey(planting())).toBe("none");
    expect(placeOptions([basil, planting(), salanova, radish]).map((o) => o.label)).toEqual([
      "Quadrant 1",
      "Quadrant 3",
      "Greenhouse",
      "No location yet",
    ]);
  });

  it("offers this year, next year and every year a planting touches", () => {
    expect(yearOptions(all, TODAY)).toEqual([2026, 2027]);
    expect(yearOptions([planting({ sow_date: "2025-10-16", harvest_start: "2025-11-25" })], TODAY)).toEqual([2025, 2026, 2027]);
  });
});

describe("list view", () => {
  const a = planting({ id: "a", crop_name: "Turnip", sow_date: "2026-10-16", harvest_start: "2026-11-25", location_quadrant: 1, location_rows: "6-7" });
  const b = planting({ id: "b", crop_name: "Radish", sow_date: "2026-11-23", harvest_start: "2026-12-21", location_quadrant: 1, location_rows: "4-5" });
  const c = planting({ id: "c", crop_name: "Broccoli", variety: "De Cicco", sow_date: "2026-11-22", transplant_date: "2026-12-20", location_quadrant: 2, location_rows: "1-2" });
  const d = planting({ id: "d", crop_name: "Fioretto", location_place: "greenhouse" });
  const ids = (list: PlantingRow[]) => list.map((p) => p.id);

  it("sorts by sow date with undated plantings last", () => {
    expect(ids(sortPlantings([d, b, c, a], "sow"))).toEqual(["a", "c", "b", "d"]);
  });

  it("sorts by first harvest with plantings that have none last", () => {
    expect(ids(sortPlantings([d, b, c, a], "harvest"))).toEqual(["a", "b", "c", "d"]);
  });

  it("sorts by crop and by place", () => {
    expect(ids(sortPlantings([d, b, c, a], "crop"))).toEqual(["c", "d", "b", "a"]);
    expect(ids(sortPlantings([d, c, a, b], "place"))).toEqual(["b", "a", "c", "d"]);
  });

  it("does not change the list it was given", () => {
    const list = [d, b, c, a];
    sortPlantings(list, "crop");
    expect(ids(list)).toEqual(["d", "b", "c", "a"]);
  });

  it("writes CSV cells a spreadsheet reads safely", () => {
    expect(csvCell("Corn Field")).toBe("Corn Field");
    expect(csvCell("Romanesco, white & purple")).toBe('"Romanesco, white & purple"');
    expect(csvCell('the "good" bed')).toBe('"the ""good"" bed"');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-12")).toBe("-12");
    expect(csvCell("- check drip line")).toBe("'- check drip line");
    expect(csvCell(null)).toBe("");
    expect(csvCell(5)).toBe("5");
  });

  it("writes one header row and one row per planting", () => {
    const csv = plantingsCsv([
      planting({
        crop_name: "Cauliflower",
        variety: "Romanesco, white & purple",
        status: "planted",
        sow_date: "2026-11-22",
        transplant_date: "2026-12-20",
        harvest_start: "2027-02-28",
        harvest_end: "2027-03-30",
        days_to_maturity: 70,
        quantity: 6,
        quantity_unit: "trays",
        bed_feet: 12,
        location_place: "farm",
        location_quadrant: 3,
        location_rows: "Corn Field",
      }),
    ]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Crop,Variety,Type,Status,Where,Quadrant,Rows,Sow,Transplant,First harvest,Last harvest,Pull out,Days to first harvest,Amount,Unit,Notes,Feet per row",
    );
    expect(lines[1]).toBe(
      'Cauliflower,"Romanesco, white & purple",Fruit & veg,planted,Farm · Quadrant 3 · Corn Field,3,Corn Field,2026-11-22,2026-12-20,2027-02-28,2027-03-30,,70,6,trays,,12',
    );
  });
});
