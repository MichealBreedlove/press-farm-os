import { describe, expect, it } from "vitest";
import { boxCalendarPages } from "@/lib/meeting/calendar-sheet";
import { boxBar, boxDatesProblem, boxGroups, boxPlantingRow, latestBoxMove, markBoxPlanted, shiftBoxPlanting, type BoxPlanting } from "@/lib/planter-beds/calendar";

const today = "2026-12-28";
const horizon = "2027-12-31";
const planting = (over: Partial<BoxPlanting> = {}): BoxPlanting => ({
  id: "p", box_id: "b14", item_id: null, name: "Cucumber", lifecycle: "annual", sow_date: "2027-03-22", planted_date: "2027-04-12",
  harvest_start: "2027-05-24", harvest_end: "2027-07-20", end_date: "2027-07-25", value_amount: 0, seasonal_months: [], status: "planned", notes: null, ...over,
});
const box = (name: string, sort_order: number) => ({ id: `b${sort_order}`, name, size: "4-ft", sort_order });

describe("boxBar", () => {
  it("reads a planned crop in the quadrants' stages", () => {
    const bar = boxBar(planting(), today, horizon)!;
    expect(bar.segments.map((s) => [s.stage, s.start, s.end])).toEqual([
      ["tray", "2027-03-22", "2027-04-11"], ["growing", "2027-04-12", "2027-05-23"], ["harvest", "2027-05-24", "2027-07-20"], ["holding", "2027-07-21", "2027-07-25"],
    ]);
    expect(bar.openEnd).toBe(false);
  });

  it("keeps a perennial in its box past its value date, gold in its months", () => {
    const mint = planting({ lifecycle: "perennial_dormant", status: "active", sow_date: null, planted_date: "2026-05-01", harvest_start: null, harvest_end: null, end_date: "2026-11-22", seasonal_months: [3, 4, 5] });
    const bar = boxBar(mint, today, horizon)!;
    expect(bar.span).toEqual({ start: "2026-05-01", end: horizon });
    expect(bar.openEnd).toBe(true);
    expect(bar.segments.map((s) => [s.stage, s.start])).toEqual([["harvest", "2026-05-01"], ["growing", "2026-06-01"], ["harvest", "2027-03-01"], ["growing", "2027-06-01"]]);
    expect(latestBoxMove(mint, today)).toBeNull();
    expect(boxBar({ ...mint, status: "removed" }, today, horizon)!.span.end).toBe("2026-11-22");
  });

  it("keeps a vine green until its first pick, then gold in its months every year", () => {
    const vine = planting({ lifecycle: "perennial_dormant", status: "active", sow_date: null, planted_date: "2026-05-01", harvest_start: "2027-08-15", harvest_end: null, end_date: null, seasonal_months: [8, 9, 10] });
    const bar = boxBar(vine, today, "2028-12-31")!;
    expect(bar.openEnd).toBe(true);
    expect(bar.segments.map((s) => [s.stage, s.start, s.end])).toEqual([
      ["growing", "2026-05-01", "2027-08-14"], ["harvest", "2027-08-15", "2027-10-31"], ["growing", "2027-11-01", "2028-07-31"], ["harvest", "2028-08-01", "2028-10-31"], ["growing", "2028-11-01", "2028-12-31"],
    ]);
  });

  it("shows a crop still in its box after its end date up to today, and a removed one only to its end", () => {
    const borage = planting({ status: "active", sow_date: null, planted_date: "2026-01-01", harvest_start: null, harvest_end: null, end_date: "2026-11-22" });
    const bar = boxBar(borage, today, horizon)!;
    expect(bar.segments.at(-1)).toEqual({ stage: "holding", start: "2026-11-23", end: today });
    expect(bar.openEnd).toBe(true);
    expect(boxBar({ ...borage, status: "removed" }, today, horizon)!.span.end).toBe("2026-11-22");
  });
});

describe("changing dates", () => {
  it("moves every date together", () => {
    expect(shiftBoxPlanting(planting(), 7)).toEqual({ sow_date: "2027-03-29", planted_date: "2027-04-19", harvest_start: "2027-05-31", harvest_end: "2027-07-27", end_date: "2027-08-01" });
    expect(shiftBoxPlanting(planting({ sow_date: null, harvest_start: null, harvest_end: null }), -1)).toEqual({ planted_date: "2027-04-11", end_date: "2027-07-24" });
  });

  it("marks one planted: later dates slip, the tray sowing stays", () => {
    expect(markBoxPlanted(planting(), "2027-04-15")).toEqual({ planted_date: "2027-04-15", harvest_start: "2027-05-27", harvest_end: "2027-07-23", end_date: "2027-07-28", status: "active" });
    expect(boxDatesProblem({ ...planting(), ...markBoxPlanted(planting(), "2027-03-01") })).toBeNull();
  });

  it("says why dates do not work", () => {
    expect(boxDatesProblem(planting())).toBeNull();
    expect(boxDatesProblem(planting({ sow_date: "2027-05-01" }))).toMatch(/tray sowing/);
    expect(boxDatesProblem(planting({ harvest_start: null }))).toMatch(/first pick too/);
    expect(boxDatesProblem(planting({ end_date: "2027-04-01" }))).toMatch(/comes out before/);
  });
});

describe("lanes", () => {
  const boxes = [box("ST2", 102), box("U1", 1), box("ST14", 14), box("G1", 201)];
  it("groups every box by where it stands, in walking order", () => {
    expect(boxGroups(boxes).map((g) => [g.label, g.boxes.map((b) => b.name)])).toEqual([["PRESS tanks", ["ST14", "ST2"]], ["PRESS grapes", ["G1"]], ["Under-Study", ["U1"]]]);
    expect(boxPlantingRow(planting(), box("U1", 1), today).location_place).toBe("understudy");
  });

  it("prints every box, with two crops in one box on two lines", () => {
    const front = planting({ id: "front", name: "Gem Marigold", sow_date: null });
    const pages = boxCalendarPages(boxes, [planting(), front], 2027, today);
    expect(pages.flatMap((p) => p.lanes.map((l) => l.label))).toEqual(["ST14", "ST2", "G1", "U1"]);
    expect(pages.every((p) => p.boxes)).toBe(true);
    expect(pages[0]!.lanes[0]!.tracks.map((t) => t.map((b) => b.name))).toEqual([["Cucumber"], ["Gem Marigold"]]);
  });
});
