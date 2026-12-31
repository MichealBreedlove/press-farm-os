import { describe, it, expect } from "vitest";
import {
  applyMilestone,
  buildLaneGroups,
  cornFieldRowOf,
  comingUp,
  dayFraction,
  deriveDates,
  diffDays,
  eventsByDate,
  expandSuccession,
  fieldSpan,
  findRowOverlaps,
  freeRowsOn,
  isIsoDate,
  isPlantingTask,
  laneKeysFor,
  nextAction,
  packTracks,
  parseRows,
  plantingCategoryForItem,
  plantingEvents,
  plantingRowsFromBody,
  plantingSegments,
  plantingSpan,
  plantingWhere,
  plantingWhereShort,
  replan,
  sanitizePlantingInput,
  spanGeometry,
  supplyGaps,
  timelineWindow,
} from "@/lib/planting-calendar";
import type { PlantingRow } from "@/lib/planting-calendar";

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

/** Direct-seeded: sow → harvest. */
const peas = planting({
  id: "peas",
  crop_name: "Sugar Snap Peas",
  sow_date: "2027-02-10",
  harvest_start: "2027-04-11",
  harvest_end: "2027-05-15",
  location_place: "farm",
  location_quadrant: 2,
  location_rows: "1-6",
});

/** Tray start: sow → transplant → harvest → held for a while. */
const tomatoes = planting({
  id: "tom",
  crop_name: "Tomatoes",
  variety: "Sungold",
  planting_stock: "transplants",
  sow_date: "2027-01-15",
  transplant_date: "2027-04-20",
  harvest_start: "2027-06-25",
  harvest_end: "2027-10-01",
  termination_date: "2027-10-15",
  location_place: "farm",
  location_quadrant: 4,
  location_rows: "1-3",
});

describe("planting dates", () => {
  it("isIsoDate accepts real dates only", () => {
    expect(isIsoDate("2027-02-10")).toBe(true);
    expect(isIsoDate("2027-02-30")).toBe(false);
    expect(isIsoDate("02/10/2027")).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });

  it("diffDays counts whole days across month, year and DST edges", () => {
    expect(diffDays("2027-02-10", "2027-02-10")).toBe(0);
    expect(diffDays("2026-12-25", "2027-01-04")).toBe(10);
    expect(diffDays("2027-03-10", "2027-03-17")).toBe(7); // spring-forward week
    expect(diffDays("2027-02-10", "2027-02-05")).toBe(-5);
  });
});

describe("plantingSegments", () => {
  it("direct-seeded: growing then harvest, no tray stage", () => {
    expect(plantingSegments(peas)).toEqual([
      { stage: "growing", start: "2027-02-10", end: "2027-04-10" },
      { stage: "harvest", start: "2027-04-11", end: "2027-05-15" },
    ]);
  });

  it("tray start: tray, growing, harvest, then holding until it is pulled", () => {
    expect(plantingSegments(tomatoes)).toEqual([
      { stage: "tray", start: "2027-01-15", end: "2027-04-19" },
      { stage: "growing", start: "2027-04-20", end: "2027-06-24" },
      { stage: "harvest", start: "2027-06-25", end: "2027-10-01" },
      { stage: "holding", start: "2027-10-02", end: "2027-10-15" },
    ]);
  });

  it("no harvest dates yet: growing runs for days-to-maturity, else a default", () => {
    expect(plantingSegments(planting({ sow_date: "2027-03-01", days_to_maturity: 28 }))).toEqual([
      { stage: "growing", start: "2027-03-01", end: "2027-03-29" },
    ]);
    expect(plantingSegments(planting({ sow_date: "2027-03-01" }))[0]?.end).toBe("2027-04-15");
  });

  it("first harvest with no end date gets a short default window", () => {
    const segs = plantingSegments(planting({ sow_date: "2027-03-01", harvest_start: "2027-03-29" }));
    expect(segs[1]).toEqual({ stage: "harvest", start: "2027-03-29", end: "2027-04-12" });
  });

  it("pulled early: nothing is drawn past the pull date", () => {
    const segs = plantingSegments({ ...peas, termination_date: "2027-04-20", status: "terminated" });
    expect(segs).toEqual([
      { stage: "growing", start: "2027-02-10", end: "2027-04-10" },
      { stage: "harvest", start: "2027-04-11", end: "2027-04-20" },
    ]);
  });

  it("bought starts (transplant date only) begin in the ground", () => {
    const segs = plantingSegments(planting({ transplant_date: "2027-03-05", harvest_start: "2027-04-01" }));
    expect(segs[0]).toEqual({ stage: "growing", start: "2027-03-05", end: "2027-03-31" });
  });

  it("no dates at all: no segments and no span", () => {
    expect(plantingSegments(planting())).toEqual([]);
    expect(plantingSpan(planting())).toBeNull();
  });

  it("fieldSpan leaves the tray weeks out; plantingSpan keeps them", () => {
    expect(plantingSpan(tomatoes)).toEqual({ start: "2027-01-15", end: "2027-10-15" });
    expect(fieldSpan(tomatoes)).toEqual({ start: "2027-04-20", end: "2027-10-15" });
  });
});

describe("milestones", () => {
  it("lists the dated milestones and marks done ones from the status", () => {
    const events = plantingEvents({ ...tomatoes, status: "growing" });
    expect(events.map((e) => [e.kind, e.date, e.done])).toEqual([
      ["sow", "2027-01-15", true],
      ["transplant", "2027-04-20", true],
      ["harvest_start", "2027-06-25", false],
      ["pull", "2027-10-15", false],
    ]);
  });

  it("pull falls back to the last harvest when there is no pull date", () => {
    expect(plantingEvents(peas).find((e) => e.kind === "pull")?.date).toBe("2027-05-15");
  });

  it("a cancelled planting has no milestones", () => {
    expect(plantingEvents({ ...peas, status: "cancelled" })).toEqual([]);
  });

  it("nextAction skips what is done and missing dates", () => {
    expect(nextAction(peas, "2027-02-01")).toMatchObject({ kind: "sow", inDays: 9, overdue: false });
    // Direct-seeded and sown: there is no transplant, so harvest is next.
    expect(nextAction({ ...peas, status: "planted" }, "2027-02-20")).toMatchObject({ kind: "harvest_start" });
    expect(nextAction({ ...tomatoes, status: "planted" }, "2027-04-25")).toMatchObject({
      kind: "transplant",
      overdue: true,
      inDays: -5,
    });
    expect(nextAction({ ...peas, status: "terminated" }, "2027-06-01")).toBeNull();
  });

  it("comingUp keeps overdue + the next two weeks, oldest first", () => {
    const list = comingUp([tomatoes, peas, planting({ id: "far", sow_date: "2027-06-01" })], "2027-02-01");
    expect(list.map((a) => [a.plantingId, a.kind])).toEqual([
      ["tom", "sow"], // 17 days overdue
      ["peas", "sow"], // in 9 days
    ]);
  });

  it("applyMilestone moves every later date by the same slip", () => {
    const patch = applyMilestone(tomatoes, "sow", "2027-01-20"); // 5 days late
    expect(patch).toEqual({
      sow_date: "2027-01-20",
      transplant_date: "2027-04-25",
      harvest_start: "2027-06-30",
      harvest_end: "2027-10-06",
      termination_date: "2027-10-20",
      status: "planted",
    });
  });

  it("applyMilestone on transplant leaves the sow date alone", () => {
    const patch = applyMilestone({ ...tomatoes, status: "planted" }, "transplant", "2027-04-17");
    expect(patch).toEqual({
      transplant_date: "2027-04-17",
      harvest_start: "2027-06-22",
      harvest_end: "2027-09-28",
      termination_date: "2027-10-12",
      status: "growing",
    });
  });

  it("applyMilestone on pull ends the harvest that day and never moves status back", () => {
    expect(applyMilestone({ ...peas, status: "harvesting" }, "pull", "2027-05-01")).toEqual({
      termination_date: "2027-05-01",
      harvest_end: "2027-05-01",
      status: "terminated",
    });
    // Correcting a sow date on a planting already in harvest keeps it in harvest.
    expect(applyMilestone({ ...peas, status: "harvesting" }, "sow", "2027-02-12").status).toBe("harvesting");
  });

  it("eventsByDate groups milestones across plantings", () => {
    const sameDay = planting({ id: "other", sow_date: "2027-02-10" });
    expect(eventsByDate([peas, sameDay])["2027-02-10"]?.map((e) => e.plantingId)).toEqual(["peas", "other"]);
  });
});

describe("rows and lanes", () => {
  it("parseRows reads ranges, lists and loose spacing", () => {
    expect(parseRows("4-5")).toEqual([4, 5]);
    expect(parseRows("1 - 13")).toHaveLength(13);
    expect(parseRows("3, 5-7")).toEqual([3, 5, 6, 7]);
    expect(parseRows("rows 6–7")).toEqual([6, 7]);
    expect(parseRows("5")).toEqual([5]);
  });

  it("parseRows returns nothing for a named spot", () => {
    expect(parseRows("Corn Field")).toEqual([]);
    expect(parseRows("")).toEqual([]);
    expect(parseRows(null)).toEqual([]);
  });

  it("laneKeysFor puts a planting in every row it covers", () => {
    expect(laneKeysFor(tomatoes)).toEqual(["q4:r1", "q4:r2", "q4:r3"]);
    expect(laneKeysFor(planting({ location_quadrant: 3, location_rows: "Corn Field" }))).toEqual(["q3:x:corn field"]);
    expect(laneKeysFor(planting({ location_place: "greenhouse" }))).toEqual(["greenhouse"]);
    expect(laneKeysFor(planting({ location_place: "farm", location: "Garlic field", location_rows: "1-14" }))).toEqual([
      "area:garlic field",
    ]);
    expect(laneKeysFor(planting())).toEqual(["none"]);
  });

  it("buildLaneGroups shows every row of every quadrant, empty ones included", () => {
    const groups = buildLaneGroups([peas, tomatoes]);
    expect(groups.map((g) => [g.key, g.lanes.length])).toEqual([
      ["q1", 12],
      ["q2", 12],
      ["q3", 13],
      ["q4", 18],
    ]);
    const q2 = groups.find((g) => g.key === "q2")!;
    expect(q2.lanes.slice(0, 7).map((l) => l.plantingIds.length)).toEqual([1, 1, 1, 1, 1, 1, 0]);
  });

  it("gives the Corn Field its own 8 rows once it is planned by row, apart from the quadrant's rows", () => {
    const fava = planting({ id: "fava", location_place: "farm", location_quadrant: 3, location_rows: "Corn Field 1-3" });
    const q3 = buildLaneGroups([fava, planting({ id: "kale", location_quadrant: 3, location_rows: "1" })]).find((g) => g.key === "q3")!;
    const corn = q3.lanes.filter((l) => !l.isRow);
    expect(corn.map((l) => l.label)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Corn Field · Row ${n}`));
    expect(corn.map((l) => l.plantingIds)).toEqual([["fava"], ["fava"], ["fava"], [], [], [], [], []]);
    expect(corn.map((l) => cornFieldRowOf(l.key))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(q3.lanes[0]!.plantingIds).toEqual(["kale"]);
    expect(plantingWhereShort(fava)).toBe("Q3 Corn Field R1-3");
  });

  it("buildLaneGroups adds lanes for named spots, the greenhouse and unplaced plantings", () => {
    const groups = buildLaneGroups([
      planting({ id: "corn", location_quadrant: 3, location_rows: "Corn Field" }),
      planting({ id: "garlic", location_place: "farm", location: "Garlic field" }),
      planting({ id: "gh", location_place: "greenhouse" }),
      planting({ id: "st", location_place: "press" }),
      planting({ id: "nowhere" }),
      planting({ id: "gone", status: "cancelled", location_quadrant: 1, location_rows: "1" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["q1", "q2", "q3", "q4", "other", "greenhouse", "planters", "none"]);
    const q3 = groups.find((g) => g.key === "q3")!;
    expect(q3.lanes[q3.lanes.length - 1]).toMatchObject({ label: "Corn Field", isRow: false, plantingIds: ["corn"] });
    expect(groups.find((g) => g.key === "other")!.lanes[0]!.label).toBe("Garlic field");
    // Cancelled plantings hold no ground.
    expect(groups.find((g) => g.key === "q1")!.lanes[0]!.plantingIds).toEqual([]);
  });

  it("a row number past the quadrant's count still gets a lane", () => {
    const groups = buildLaneGroups([planting({ location_quadrant: 1, location_rows: "14" })]);
    expect(groups.find((g) => g.key === "q1")!.lanes).toHaveLength(14);
  });

  it("findRowOverlaps reports different crops sharing a row, not successions of one crop", () => {
    const lettuce = planting({
      id: "let",
      crop_name: "Salanova",
      sow_date: "2027-04-01",
      harvest_start: "2027-05-01",
      harvest_end: "2027-05-30",
      location_quadrant: 2,
      location_rows: "6",
    });
    const secondPeas = { ...peas, id: "peas2", sow_date: "2027-02-24", harvest_start: "2027-04-25", harvest_end: "2027-05-29" };
    const all = [peas, secondPeas, lettuce];
    const overlaps = findRowOverlaps(all, buildLaneGroups(all));
    expect(overlaps).toHaveLength(2); // lettuce vs each pea sowing, row 6 only
    expect(overlaps[0]).toMatchObject({
      laneKey: "q2:r6",
      laneLabel: "Quadrant 2 · Row 6",
      span: { start: "2027-04-01", end: "2027-05-15" },
    });
  });

  it("a tray stage does not count as holding the row", () => {
    const early = planting({
      id: "early",
      crop_name: "Mustard",
      sow_date: "2027-01-10",
      harvest_start: "2027-02-10",
      harvest_end: "2027-04-10",
      location_quadrant: 4,
      location_rows: "1",
    });
    const all = [tomatoes, early];
    // Tomatoes are in trays until 4/20; the mustard is out by 4/10.
    expect(findRowOverlaps(all, buildLaneGroups(all))).toEqual([]);
  });

  it("freeRowsOn counts numbered rows with nothing in the ground that day", () => {
    const groups = buildLaneGroups([peas, tomatoes]);
    expect(freeRowsOn([peas, tomatoes], groups, "2027-03-01")).toEqual({ q1: 12, q2: 6, q3: 13, q4: 18 });
    expect(freeRowsOn([peas, tomatoes], groups, "2027-07-01")).toEqual({ q1: 12, q2: 12, q3: 13, q4: 15 });
  });

  it("packTracks stacks spans that share days", () => {
    const { tracks, count } = packTracks([
      { id: "a", start: "2027-01-01", end: "2027-01-31" },
      { id: "b", start: "2027-01-15", end: "2027-02-15" },
      { id: "c", start: "2027-02-01", end: "2027-02-28" },
    ]);
    expect(tracks).toEqual({ a: 0, b: 1, c: 0 });
    expect(count).toBe(2);
    expect(packTracks([]).count).toBe(1);
  });

  it("plantingWhere reads naturally with and without a named spot", () => {
    expect(plantingWhere(tomatoes)).toBe("Farm · Quadrant 4 · Rows 1-3");
    expect(plantingWhere(planting({ location_place: "farm", location: "Garlic field", location_rows: "1-14" }))).toBe(
      "Garlic field · Rows 1-14",
    );
    expect(plantingWhere(planting({ location_place: "greenhouse" }))).toBe("Greenhouse");
    expect(plantingWhere(planting())).toBeNull();
    expect(plantingWhereShort(tomatoes)).toBe("Q4 R1-3");
    expect(plantingWhereShort(planting({ location: "Back wall" }))).toBe("Back wall");
    // A named spot in the rows box is not a row number.
    const cornField = planting({ location_place: "farm", location_quadrant: 3, location_rows: "Corn Field" });
    expect(plantingWhereShort(cornField)).toBe("Q3 Corn Field");
    expect(plantingWhere(cornField)).toBe("Farm · Quadrant 3 · Corn Field");
    expect(plantingWhereShort(planting({ location_quadrant: 2 }))).toBe("Q2");
  });
});

describe("supply", () => {
  const sowing = (id: string, start: string, end: string) =>
    planting({ id, sow_date: "2027-01-01", harvest_start: start, harvest_end: end });

  it("no gap when harvest windows touch or overlap", () => {
    expect(
      supplyGaps([sowing("a", "2027-03-01", "2027-03-14"), sowing("b", "2027-03-15", "2027-03-28")]),
    ).toEqual([]);
    expect(
      supplyGaps([sowing("a", "2027-03-01", "2027-03-20"), sowing("b", "2027-03-10", "2027-03-28")]),
    ).toEqual([]);
  });

  it("reports the days between two sowings' harvests", () => {
    expect(
      supplyGaps([sowing("b", "2027-04-01", "2027-04-14"), sowing("a", "2027-03-01", "2027-03-14")]),
    ).toEqual([{ start: "2027-03-15", end: "2027-03-31", days: 17 }]);
  });

  it("a long window covers a short one inside it; cancelled sowings do not count", () => {
    const long = sowing("a", "2027-03-01", "2027-05-01");
    const inside = sowing("b", "2027-03-10", "2027-03-20");
    const later = sowing("c", "2027-05-10", "2027-05-20");
    expect(supplyGaps([long, inside, later])).toEqual([{ start: "2027-05-02", end: "2027-05-09", days: 8 }]);
    expect(supplyGaps([long, { ...later, status: "cancelled" }])).toEqual([]);
  });
});

describe("planning helpers", () => {
  it("deriveDates counts maturity from the sow date when direct-seeded", () => {
    expect(
      deriveDates({ sowDate: "2027-02-10", transplant: false, trayDays: 28, daysToMaturity: 60, harvestDays: 30 }),
    ).toEqual({
      sow_date: "2027-02-10",
      transplant_date: null,
      harvest_start: "2027-04-11",
      harvest_end: "2027-05-11",
    });
  });

  it("deriveDates counts maturity from the transplant date for tray starts", () => {
    expect(
      deriveDates({ sowDate: "2027-01-15", transplant: true, trayDays: 42, daysToMaturity: 57, harvestDays: 90 }),
    ).toEqual({
      sow_date: "2027-01-15",
      transplant_date: "2027-02-26",
      harvest_start: "2027-04-24",
      harvest_end: "2027-07-23",
    });
  });

  it("expandSuccession repeats a planting with every date moved together", () => {
    const rows = expandSuccession(
      { crop_name: "Radish", sow_date: "2027-03-01", harvest_start: "2027-03-29", harvest_end: "2027-04-12", transplant_date: null },
      14,
      3,
    );
    expect(rows.map((r) => [r.sow_date, r.harvest_start, r.harvest_end])).toEqual([
      ["2027-03-01", "2027-03-29", "2027-04-12"],
      ["2027-03-15", "2027-04-12", "2027-04-26"],
      ["2027-03-29", "2027-04-26", "2027-05-10"],
    ]);
    expect(rows[2]).toMatchObject({ crop_name: "Radish", transplant_date: null });
  });

  it("expandSuccession is capped and never returns fewer than one", () => {
    expect(expandSuccession({ sow_date: "2027-03-01" }, 7, 500)).toHaveLength(26);
    expect(expandSuccession({ sow_date: "2027-03-01" }, 7, 0)).toHaveLength(1);
  });

  it("plantingCategoryForItem maps catalog categories onto the table's list", () => {
    expect(plantingCategoryForItem("flowers")).toBe("flowers");
    expect(plantingCategoryForItem("herbs_leaves")).toBe("herbs");
    expect(plantingCategoryForItem("fruit_veg")).toBe("fruit");
    expect(plantingCategoryForItem("kits")).toBe("other");
    expect(plantingCategoryForItem(null)).toBe("other");
  });
});

describe("timeline window", () => {
  const win = timelineWindow(2026, 11, 12);

  it("covers whole months across the year boundary", () => {
    expect(win.start).toBe("2026-11-01");
    expect(win.end).toBe("2027-10-31");
    expect(win.totalDays).toBe(365);
    expect(win.months.map((m) => m.label).join(" ")).toBe("Nov Dec Jan Feb Mar Apr May Jun Jul Aug Sep Oct");
    expect(win.months[2]).toMatchObject({ key: "2027-01", offset: 61, days: 31 });
  });

  it("spanGeometry clips to the window and drops spans outside it", () => {
    expect(spanGeometry({ start: "2026-11-01", end: "2026-11-30" }, win)).toEqual({ left: 0, width: 30 / 365 });
    const clipped = spanGeometry({ start: "2026-10-01", end: "2026-11-10" }, win)!;
    expect(clipped.left).toBe(0);
    expect(clipped.width).toBeCloseTo(10 / 365);
    expect(spanGeometry({ start: "2028-01-01", end: "2028-02-01" }, win)).toBeNull();
  });

  it("dayFraction places a day, or null outside the window", () => {
    expect(dayFraction("2026-11-01", win)).toBe(0);
    expect(dayFraction("2026-12-01", win)).toBeCloseTo(30 / 365);
    expect(dayFraction("2026-10-31", win)).toBeNull();
  });
});

describe("sanitizePlantingInput", () => {
  it("keeps known fields, trims text and sets the season from the first date", () => {
    const { values, error } = sanitizePlantingInput({
      crop_name: "  Sugar Snap Peas ",
      variety: "",
      sow_date: "2027-02-10",
      harvest_start: "2027-04-11",
      status: "planned",
      quantity: "6",
      quantity_unit: "rows",
      location_place: "farm",
      location_quadrant: 2,
      location_rows: " 1-6 ",
      farm_id: "should-not-pass",
      id: "nor-this",
    });
    expect(error).toBeNull();
    expect(values).toEqual({
      crop_name: "Sugar Snap Peas",
      variety: null,
      sow_date: "2027-02-10",
      harvest_start: "2027-04-11",
      status: "planned",
      quantity: 6,
      quantity_unit: "rows",
      location_place: "farm",
      location_quadrant: 2,
      location_rows: "1-6",
      season: 2027,
    });
  });

  it("requires a crop name on create but not on a partial update", () => {
    expect(sanitizePlantingInput({ sow_date: "2027-02-10" }).error).toMatch(/crop name/i);
    expect(sanitizePlantingInput({ status: "growing" }, { partial: true })).toEqual({
      values: { status: "growing" },
      error: null,
    });
  });

  it("rejects bad dates and unknown statuses; clears a date sent as empty", () => {
    expect(sanitizePlantingInput({ crop_name: "Radish", sow_date: "2/10/27" }).error).toMatch(/sow date/);
    expect(sanitizePlantingInput({ status: "exploded" }, { partial: true }).error).toMatch(/status/);
    expect(sanitizePlantingInput({ transplant_date: "" }, { partial: true }).values).toEqual({ transplant_date: null });
  });

  it("falls back to a given year when a new planting has no dates", () => {
    expect(sanitizePlantingInput({ crop_name: "Borage" }, { fallbackYear: 2027 }).values.season).toBe(2027);
  });

  it("drops junk ids, categories and out-of-range numbers to null", () => {
    const { values } = sanitizePlantingInput(
      { item_id: "not-a-uuid", category: "vegetables", days_to_maturity: -4, quantity: "lots" },
      { partial: true },
    );
    expect(values).toEqual({ item_id: null, category: null, days_to_maturity: null, quantity: null });
  });
});

describe("plantingRowsFromBody", () => {
  const body = { crop_name: "Radish", sow_date: "2026-12-21", harvest_start: "2027-01-18", harvest_end: "2027-02-01" };

  it("returns one row when nothing repeats", () => {
    expect(plantingRowsFromBody(body).rows).toHaveLength(1);
    expect(plantingRowsFromBody({ ...body, repeat: { everyDays: 14, count: 1 } }).rows).toHaveLength(1);
  });

  it("does not pre-complete a repeated planting", () => {
    const { rows } = plantingRowsFromBody({ ...body, status: "planted", repeat: { everyDays: 14, count: 4 } });
    expect(rows.map(r => r.status)).toEqual(["planted", "planned", "planned", "planned"]);
  });

  it("repeats the planting and gives each sowing its own season year", () => {
    const { rows, error } = plantingRowsFromBody({ ...body, repeat: { everyDays: 14, count: 3 } });
    expect(error).toBeNull();
    expect(rows.map((r) => [r.sow_date, r.season])).toEqual([
      ["2026-12-21", 2026],
      ["2027-01-04", 2027],
      ["2027-01-18", 2027],
    ]);
    expect(rows.every((r) => r.crop_name === "Radish")).toBe(true);
  });

  it("refuses to repeat a planting with no dates, and passes validation errors up", () => {
    expect(plantingRowsFromBody({ crop_name: "Radish", repeat: { everyDays: 14, count: 3 } }).error).toMatch(/sow date/);
    expect(plantingRowsFromBody({ repeat: { everyDays: 14, count: 3 } }).error).toMatch(/crop name/i);
  });
});

describe("sanitizePlantingInput season on updates", () => {
  it("only re-dates the season when the sow date moves", () => {
    expect(sanitizePlantingInput({ termination_date: "2028-01-05" }, { partial: true }).values).toEqual({
      termination_date: "2028-01-05",
    });
    expect(sanitizePlantingInput({ sow_date: "2027-12-28" }, { partial: true }).values).toEqual({
      sow_date: "2027-12-28",
      season: 2027,
    });
  });
});

describe("replan", () => {
  const draft = {
    sow_date: "2027-01-15",
    transplant: true,
    trayDays: 42,
    daysToMaturity: 57,
    harvestDays: 90,
    transplant_date: null,
    harvest_start: null,
    harvest_end: null,
  };

  it("works every date forward from the sow date", () => {
    expect(replan(draft, "sow_date")).toMatchObject({
      transplant_date: "2027-02-26",
      harvest_start: "2027-04-24",
      harvest_end: "2027-07-23",
    });
  });

  it("switching to direct seed drops the transplant and pulls harvest earlier", () => {
    expect(replan({ ...draft, transplant: false }, "transplant")).toMatchObject({
      transplant_date: null,
      harvest_start: "2027-03-13",
    });
  });

  it("a hand-set transplant date updates days in trays and what follows", () => {
    const planned = replan(draft, "sow_date");
    expect(replan({ ...planned, transplant_date: "2027-03-01" }, "transplant_date")).toMatchObject({
      trayDays: 45,
      harvest_start: "2027-04-27",
      harvest_end: "2027-07-26",
    });
  });

  it("a hand-set first harvest updates days to maturity and moves only the last harvest", () => {
    const planned = replan(draft, "sow_date");
    expect(replan({ ...planned, harvest_start: "2027-05-01" }, "harvest_start")).toMatchObject({
      transplant_date: "2027-02-26",
      daysToMaturity: 64,
      harvest_end: "2027-07-30",
    });
  });

  it("a hand-set last harvest only updates how long the harvest lasts", () => {
    const planned = replan(draft, "sow_date");
    expect(replan({ ...planned, harvest_end: "2027-05-24" }, "harvest_end")).toMatchObject({
      harvestDays: 30,
      harvest_start: "2027-04-24",
    });
  });

  it("does nothing without a sow date", () => {
    const blank = { ...draft, sow_date: "" };
    expect(replan(blank, "daysToMaturity")).toBe(blank);
  });
});

describe("isPlantingTask", () => {
  const custom = (title: string) => ({ type: "custom", title });

  it("takes sow / transplant / terminate tasks whatever they are called", () => {
    expect(isPlantingTask({ type: "sow", title: "Radish (recurring every 14d)" })).toBe(true);
    expect(isPlantingTask({ type: "transplant", title: "Move the Salanova lettuce out of trays into the ground" })).toBe(true);
    expect(isPlantingTask({ type: "terminate", title: "Take the tomatoes out" })).toBe(true);
  });

  it("reads the title of tasks typed custom — how the task form saves most of them", () => {
    expect(isPlantingTask(custom("Plant society garlic"))).toBe(true);
    expect(isPlantingTask(custom("Transplant broccoli when ready"))).toBe(true);
    expect(isPlantingTask(custom("Transplant Cauliflowers to corn field"))).toBe(true);
    expect(isPlantingTask(custom("Seed broccoli trays : 6 EA"))).toBe(true);
    expect(isPlantingTask(custom("Remove bean plants from the bean trellis"))).toBe(true);
  });

  it("leaves other field work out — whole words only", () => {
    expect(isPlantingTask({ type: "maintenance", title: "Put frost cloth over the succulent planter boxes" })).toBe(false);
    expect(isPlantingTask(custom("De-weed broccoli rows"))).toBe(false);
    expect(isPlantingTask(custom("Remove any weeds from the mustard/kale rows"))).toBe(false);
    expect(isPlantingTask(custom("Clean walkways of farm"))).toBe(false);
    expect(isPlantingTask(custom("Remove grape trellis"))).toBe(false);
  });
});
