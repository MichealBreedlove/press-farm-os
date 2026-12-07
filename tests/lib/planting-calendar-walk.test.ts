import { describe, it, expect } from "vitest";
import {
  DEFAULT_FIELD_LAYOUT,
  buildLaneGroups,
  extendHarvest,
  isOnTheWalk,
  notesForStop,
  plantingFoundOnWalk,
  pushDates,
  rowsByQuadrant,
  stageOn,
  walkActions,
  walkGroups,
} from "@/lib/planting-calendar";
import type { PlantingRow, RowNote } from "@/lib/planting-calendar";
import { taskFromNote } from "@/lib/notes";

const TODAY = "2026-12-07";

const row = (over: Partial<PlantingRow> & { id: string }): PlantingRow => ({
  crop_name: "Radish",
  variety: null,
  category: "roots",
  item_id: null,
  status: "planted",
  planting_stock: "seeds",
  sow_date: "2026-11-23",
  transplant_date: null,
  harvest_start: "2026-12-21",
  harvest_end: "2027-01-04",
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

const groupsFor = (plantings: PlantingRow[]) => buildLaneGroups(plantings, rowsByQuadrant(DEFAULT_FIELD_LAYOUT));

describe("isOnTheWalk", () => {
  it("takes what is in the ground today", () => {
    expect(isOnTheWalk(row({ id: "a" }), TODAY)).toBe(true);
  });

  it("takes a sowing or a transplant due in the next two weeks, and one that is late", () => {
    const soon = row({ id: "a", status: "planned", sow_date: "2026-12-18", harvest_start: "2027-01-15", harvest_end: "2027-01-29" });
    expect(isOnTheWalk(soon, TODAY)).toBe(true);
    const far = row({ id: "b", status: "planned", sow_date: "2027-02-10", harvest_start: "2027-03-10", harvest_end: "2027-03-24" });
    expect(isOnTheWalk(far, TODAY)).toBe(false);
    const trays = row({ id: "c", planting_stock: "transplants", sow_date: "2026-11-27", transplant_date: "2026-12-15", harvest_start: "2027-02-13", harvest_end: "2027-03-15" });
    expect(isOnTheWalk(trays, TODAY)).toBe(true);
  });

  it("takes a row past its last day that nobody marked as pulled", () => {
    const stale = row({ id: "a", status: "harvesting", sow_date: "2026-09-01", harvest_start: "2026-10-01", harvest_end: "2026-10-31" });
    expect(isOnTheWalk(stale, TODAY)).toBe(true);
  });

  it("leaves out what was pulled or cancelled", () => {
    expect(isOnTheWalk(row({ id: "a", status: "terminated" }), TODAY)).toBe(false);
    expect(isOnTheWalk(row({ id: "a", status: "cancelled" }), TODAY)).toBe(false);
  });
});

describe("walkGroups", () => {
  const plantings = [
    row({ id: "radish-1" }),
    row({ id: "radish-2", sow_date: "2026-12-07", harvest_start: "2027-01-04", harvest_end: "2027-01-18" }),
    row({ id: "peas", crop_name: "Peas", status: "planned", sow_date: "2027-02-10", harvest_start: "2027-04-11", harvest_end: "2027-05-15", location_quadrant: 2, location_rows: "5-6", bed_feet: null }),
    row({ id: "garlic", crop_name: "Garlic", sow_date: "2026-12-01", harvest_start: "2027-06-15", harvest_end: "2027-07-01", location_quadrant: null, location_rows: null, location: "Garlic field", bed_feet: null }),
  ];
  const groups = walkGroups(plantings, groupsFor(plantings), DEFAULT_FIELD_LAYOUT, TODAY);

  it("walks every numbered row of every quadrant in order, empty ones too", () => {
    expect(groups.slice(0, 4).map((g) => [g.label, g.stops.length])).toEqual([
      ["Quadrant 1", 12],
      ["Quadrant 2", 12],
      ["Quadrant 3", 13],
      ["Quadrant 4", 18],
    ]);
    expect(groups[0]!.stops.map((s) => s.row)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("puts what is there in its row, oldest sowing first, with the feet in use today", () => {
    const row4 = groups[0]!.stops[3]!;
    expect(row4).toMatchObject({ key: "q1:r4", label: "Row 4", quadrant: 1, row: 4 });
    expect(row4.plantings.map((p) => p.id)).toEqual(["radish-1", "radish-2"]);
    expect(row4.use).toEqual({ used: 10, rowFeet: 25 });
    expect(groups[0]!.stops[0]!.plantings).toEqual([]);
    expect(groups[0]!.stops[0]!.use).toBeNull();
  });

  it("leaves a planting months away out of its rows for now", () => {
    expect(groups[1]!.stops[4]!.plantings).toEqual([]);
  });

  it("adds ground outside the rows only where something is growing", () => {
    const other = groups.find((g) => g.key === "other");
    expect(other?.stops.map((s) => [s.label, s.row, s.plantings.map((p) => p.id)])).toEqual([["Garlic field", null, ["garlic"]]]);
  });
});

describe("stageOn", () => {
  it("says where a planting stands today", () => {
    expect(stageOn(row({ id: "a" }), TODAY)).toEqual({ kind: "growing", label: "Growing" });
    expect(stageOn(row({ id: "a", status: "harvesting" }), "2026-12-25")).toEqual({ kind: "harvest", label: "Harvest" });
    expect(stageOn(row({ id: "a", status: "planned" }), TODAY)).toEqual({ kind: "planned", label: "Not started" });
    expect(stageOn(row({ id: "a", status: "harvesting" }), "2027-02-01")).toEqual({ kind: "over", label: "Past its last day" });
    const trays = row({ id: "c", planting_stock: "transplants", sow_date: "2026-11-27", transplant_date: "2026-12-25" });
    expect(stageOn(trays, TODAY)).toEqual({ kind: "tray", label: "In trays" });
  });
});

describe("push a week / extend harvest", () => {
  it("moves every date that has not happened yet, and leaves the done ones", () => {
    const planned = row({ id: "a", status: "planned", sow_date: "2026-12-10" });
    expect(pushDates(planned, 7, TODAY)).toEqual({ sow_date: "2026-12-17", harvest_start: "2026-12-28", harvest_end: "2027-01-11" });
    // Sown already: only the harvest moves.
    expect(pushDates(row({ id: "a" }), 7, TODAY)).toEqual({ harvest_start: "2026-12-28", harvest_end: "2027-01-11" });
    const trays = row({ id: "c", planting_stock: "transplants", sow_date: "2026-11-27", transplant_date: "2026-12-25", harvest_start: "2027-02-23", harvest_end: "2027-03-25" });
    expect(pushDates(trays, 7, TODAY)).toEqual({ transplant_date: "2027-01-01", harvest_start: "2027-03-02", harvest_end: "2027-04-01" });
    expect(pushDates(row({ id: "a", status: "terminated" }), 7, TODAY)).toEqual({});
  });

  it("pushes a late step to a week from today, not a week from the day it was missed", () => {
    // Sowing was due Nov 27 — ten days ago. Pushed a week it is due Dec 14, and the harvest moves the same 17 days.
    const late = row({ id: "a", status: "planned", sow_date: "2026-11-27", harvest_start: "2026-12-25", harvest_end: "2027-01-08" });
    expect(pushDates(late, 7, TODAY)).toEqual({ sow_date: "2026-12-14", harvest_start: "2027-01-11", harvest_end: "2027-01-25" });
  });

  it("extends the harvest, taking a pull date on or after it along", () => {
    expect(extendHarvest(row({ id: "a", status: "harvesting" }), 7, TODAY)).toEqual({ harvest_end: "2027-01-11" });
    expect(extendHarvest(row({ id: "a", status: "harvesting", termination_date: "2027-01-10" }), 7, TODAY)).toEqual({
      harvest_end: "2027-01-11",
      termination_date: "2027-01-17",
    });
    // No end on record: the default harvest length, then the week.
    expect(extendHarvest(row({ id: "a", harvest_end: null }), 7, TODAY)).toEqual({ harvest_end: "2027-01-11" });
    expect(extendHarvest(row({ id: "a", harvest_start: null, harvest_end: null }), 7, TODAY)).toEqual({});
  });

  it("extends a harvest that is past its last day to a week from today", () => {
    const stale = row({ id: "a", status: "harvesting", sow_date: "2026-09-01", harvest_start: "2026-10-10", harvest_end: "2026-11-20", termination_date: "2026-11-25" });
    expect(extendHarvest(stale, 7, TODAY)).toEqual({ harvest_end: "2026-12-14", termination_date: "2026-12-19" });
  });

  it("offers the next step, and push or extend to go with it", () => {
    expect(walkActions(row({ id: "a", status: "planned", sow_date: "2026-12-10" }), TODAY)).toEqual({ next: "sow", shift: "push" });
    expect(walkActions(row({ id: "a" }), TODAY)).toEqual({ next: "harvest_start", shift: "push" });
    expect(walkActions(row({ id: "a", status: "harvesting" }), TODAY)).toEqual({ next: "pull", shift: "extend" });
    expect(walkActions(row({ id: "a", status: "terminated" }), TODAY)).toEqual({ next: null, shift: null });
  });
});

describe("plantingFoundOnWalk — add what's here", () => {
  const base = { cropName: " Chard ", itemId: null, category: "leaf", quadrant: 3, row: 7, feet: 12, today: TODAY };

  it("records it as sown where it stands, with a harvest window from the catalog", () => {
    expect(plantingFoundOnWalk({ ...base, sowDate: "2026-11-23", daysToMaturity: 50 })).toMatchObject({
      crop_name: "Chard",
      sow_date: "2026-11-23",
      harvest_start: "2027-01-12",
      harvest_end: "2027-02-11",
      status: "planted",
      location_place: "farm",
      location_quadrant: 3,
      location_rows: "7",
      bed_feet: 12,
      tasks_on: false,
    });
  });

  it("is harvesting when its first harvest day has come, and stays on the calendar two more weeks at least", () => {
    const body = plantingFoundOnWalk({ ...base, sowDate: "2026-09-07", daysToMaturity: 50 });
    // 9/7 + 50 = 10/27, + 30 = 11/26: already over by the numbers, but it is plainly still there.
    expect(body).toMatchObject({ status: "harvesting", harvest_start: "2026-10-27", harvest_end: "2026-12-21" });
  });

  it("promises no harvest when the catalog has no days to maturity", () => {
    expect(plantingFoundOnWalk({ ...base, feet: null, sowDate: "2026-11-01", daysToMaturity: null })).toMatchObject({
      harvest_start: null,
      harvest_end: null,
      status: "planted",
      bed_feet: null,
    });
  });
});

describe("notes on the walk", () => {
  const note = (over: Partial<RowNote> & { id: string }): RowNote => ({
    date: "2026-12-01",
    text: "Aphids on the north end",
    location_quadrant: null,
    location_rows: null,
    planting_id: null,
    photo_urls: [],
    task_id: null,
    ...over,
  });
  const plantings = [row({ id: "radish-1" })];
  const stop = walkGroups(plantings, groupsFor(plantings), DEFAULT_FIELD_LAYOUT, TODAY)[0]!.stops[3]!;

  it("belong to the row they were taken in, or to a planting standing there — newest first", () => {
    const notes = [
      note({ id: "n1", location_quadrant: 1, location_rows: "4", date: "2026-11-20" }),
      note({ id: "n2", location_quadrant: 1, location_rows: "5" }),
      note({ id: "n3", planting_id: "radish-1", date: "2026-12-05" }),
      note({ id: "n4", location_quadrant: 2, location_rows: "4" }),
      note({ id: "n5", location_quadrant: 1, location_rows: "3-5", date: "2026-12-02" }),
    ];
    expect(notesForStop(notes, stop).map((n) => n.id)).toEqual(["n3", "n5", "n1"]);
  });

  it("become a task in the same place with the same pictures, for anyone", () => {
    const photo = "https://rxdfjaseilmjvcwamqyk.supabase.co/storage/v1/object/public/item-photos/notes/aphids-1.jpg";
    const task = taskFromNote(
      { text: "Aphids on the north end. Spray with soap Thursday morning.", location_place: "farm", location_quadrant: 1, location_rows: "4", photo_urls: [photo, "https://evil.example/x.jpg"] },
      "2026-12-08",
    );
    expect(task).toMatchObject({
      title: "Aphids on the north end",
      description: "Aphids on the north end. Spray with soap Thursday morning.",
      type: "custom",
      source: "manual",
      due_date: "2026-12-08",
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4",
      photo_urls: [photo],
      assignee_ids: [],
      assigned_to: null,
    });
  });

  it("keeps a short note as the title alone and trims a long first line at a word", () => {
    expect(taskFromNote({ text: "Fix the drip line", location_place: null, location_quadrant: null, location_rows: null, photo_urls: [] }, "2026-12-08")).toMatchObject({
      title: "Fix the drip line",
      description: null,
    });
    const long = "The drip line along the whole east side of this row has come loose from its stakes and is spraying the path instead of the bed";
    const task = taskFromNote({ text: long, location_place: null, location_quadrant: null, location_rows: null, photo_urls: null }, "2026-12-08");
    expect(task.title.length).toBeLessThanOrEqual(90);
    expect(task.title.endsWith("…")).toBe(true);
    expect(task.description).toBe(long);
  });
});
