import { describe, it, expect } from "vitest";
import {
  clampCopyWeeks,
  copyNotes,
  copyOfPlanting,
  defaultCopyRange,
  plantingRowsFromBatch,
  seasonCopies,
} from "@/lib/planting-calendar";
import type { PlantingRow } from "@/lib/planting-calendar";

const row = (over: Partial<PlantingRow> & { id: string }): PlantingRow => ({
  crop_name: "Radish",
  variety: null,
  category: "roots",
  item_id: "11111111-1111-4111-8111-111111111111",
  status: "harvesting",
  planting_stock: "seeds",
  sow_date: "2026-11-23",
  transplant_date: null,
  harvest_start: "2026-12-21",
  harvest_end: "2027-01-20",
  termination_date: null,
  days_to_maturity: 28,
  quantity: 5,
  quantity_unit: "row_ft",
  bed_feet: 5,
  location: null,
  location_place: "farm",
  location_quadrant: 1,
  location_rows: "4-5",
  notes: "Direct seed, one seed every 1/2 inch. Loaded 2026-12-07 from the task list (migration 113).",
  tasks_on: false,
  task_assignee_ids: ["22222222-2222-4222-8222-222222222222"],
  ...over,
});

const YEAR = { weeks: 52, keepRows: true, tasksOn: true };
const RANGE = { start: "2026-01-01", end: "2026-12-31" };

describe("copy a season", () => {
  it("offers the calendar year today falls in", () => {
    expect(defaultCopyRange("2026-12-07")).toEqual(RANGE);
  });

  it("keeps the number of weeks whole and within three years", () => {
    expect(clampCopyWeeks(52)).toBe(52);
    expect(clampCopyWeeks(0)).toBe(1);
    expect(clampCopyWeeks(51.6)).toBe(52);
    expect(clampCopyWeeks(900)).toBe(156);
    expect(clampCopyWeeks(Number.NaN)).toBe(52);
  });

  it("moves every date 52 weeks — the same day of the week — and starts over as planned", () => {
    const { body, planting } = copyOfPlanting(row({ id: "a", termination_date: "2027-01-25" }), YEAR);
    expect(body).toMatchObject({
      crop_name: "Radish",
      sow_date: "2027-11-22",
      transplant_date: null,
      harvest_start: "2027-12-20",
      harvest_end: "2028-01-19",
      termination_date: "2028-01-24",
      status: "planned",
      tasks_on: true,
      bed_feet: 5,
      days_to_maturity: 28,
      item_id: "11111111-1111-4111-8111-111111111111",
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4-5",
    });
    // 2026-11-23 and 2027-11-22 are both Mondays.
    expect(new Date("2026-11-23T12:00:00Z").getUTCDay()).toBe(new Date(`${body.sow_date}T12:00:00Z`).getUTCDay());
    // The people a planting's tasks went to are not carried over.
    expect(body).not.toHaveProperty("task_assignee_ids");
    expect(planting.status).toBe("planned");
  });

  it("drops the sentence that says where the original came from, and keeps how it is grown", () => {
    expect(copyNotes("Direct seed, one seed every 1/2 inch. Loaded 2026-12-07 from the task list (migration 113).")).toBe(
      "Direct seed, one seed every 1/2 inch.",
    );
    expect(copyNotes("Loaded 2026-12-07 from the task list (migration 113).")).toBeNull();
    expect(copyNotes("128-cell trays, about 250 plants")).toBe("128-cell trays, about 250 plants");
    expect(copyNotes(null)).toBeNull();
  });

  it("can leave the rows behind so each copy is placed again", () => {
    const { body } = copyOfPlanting(row({ id: "a", location: "Corn Field" }), { ...YEAR, keepRows: false });
    expect(body).toMatchObject({ location: null, location_place: "farm", location_quadrant: null, location_rows: null });
  });

  it("takes plantings that started in the range, in the order they start, and leaves cancelled ones behind", () => {
    const plantings = [
      row({ id: "late", crop_name: "Fava", sow_date: "2026-12-03", harvest_start: "2027-01-22", harvest_end: "2027-02-21" }),
      row({ id: "early", crop_name: "Turnip", sow_date: "2026-10-16", harvest_start: "2026-11-25", harvest_end: "2026-12-25" }),
      row({ id: "before", crop_name: "Garlic", sow_date: "2025-11-01", harvest_start: "2026-06-01", harvest_end: "2026-06-20" }),
      row({ id: "gone", crop_name: "Peas", status: "cancelled", sow_date: "2026-03-01" }),
      // No sow date: it starts the day it was transplanted.
      row({ id: "plugs", crop_name: "Lettuce", sow_date: null, transplant_date: "2026-11-21", harvest_start: "2027-01-05", harvest_end: "2027-02-04" }),
    ];
    const copies = seasonCopies(plantings, RANGE, YEAR);
    expect(copies.map((c) => [c.sourceId, c.startsOn])).toEqual([
      ["early", "2027-10-15"],
      ["plugs", "2027-11-20"],
      ["late", "2027-12-02"],
    ]);
    expect(copies.every((c) => !c.duplicate)).toBe(true);
  });

  it("marks a copy the calendar already holds, one for one", () => {
    const a = row({ id: "a" });
    const b = row({ id: "b", location_rows: "6" });
    // One of the two radish sowings of 2026-11-23 has already been copied.
    const copied = row({ id: "c", status: "planned", sow_date: "2027-11-22", harvest_start: "2027-12-20", harvest_end: "2028-01-19" });
    const first = seasonCopies([a, b, copied], RANGE, YEAR);
    expect(first.map((c) => c.duplicate)).toEqual([true, false]);
    // Once both exist, both are duplicates: running the copy again adds nothing.
    const again = seasonCopies([a, b, copied, { ...copied, id: "d" }], RANGE, YEAR);
    expect(again.map((c) => c.duplicate)).toEqual([true, true]);
    // A different variety starting the same day is its own planting.
    const other = seasonCopies([a, { ...copied, variety: "Easter Egg" }], RANGE, YEAR);
    expect(other.map((c) => c.duplicate)).toEqual([false]);
  });

  it("a planting with no dates is not copied", () => {
    const undated = row({ id: "x", sow_date: null, harvest_start: null, harvest_end: null });
    expect(seasonCopies([undated], RANGE, YEAR)).toEqual([]);
  });
});

describe("plantingRowsFromBatch", () => {
  const body = (over: Record<string, unknown> = {}) => copyOfPlanting(row({ id: "a", ...over }), YEAR).body;

  it("cleans each planting and dates its season from its own first date", () => {
    const { rows, error } = plantingRowsFromBatch([body(), body({ crop_name: "Turnip", sow_date: "2026-01-05" })]);
    expect(error).toBeNull();
    expect(rows.map((r) => [r.crop_name, r.sow_date, r.season, r.status, r.tasks_on])).toEqual([
      ["Radish", "2027-11-22", 2027, "planned", true],
      ["Turnip", "2027-01-04", 2027, "planned", true],
    ]);
  });

  it("refuses an empty list, a list that is too long, and a bad planting — naming which one", () => {
    expect(plantingRowsFromBatch([]).error).toMatch(/no plantings/i);
    expect(plantingRowsFromBatch("nope").error).toMatch(/no plantings/i);
    expect(plantingRowsFromBatch(Array.from({ length: 101 }, () => body())).error).toMatch(/at most 100/);
    expect(plantingRowsFromBatch([body(), { ...body(), crop_name: "" }]).error).toMatch(/^Planting 2: /);
  });

  it("refuses plantings that do not all carry the same fields", () => {
    const short = { crop_name: "Radish", sow_date: "2027-11-22" };
    expect(plantingRowsFromBatch([body(), short]).error).toMatch(/same fields/);
  });
});
