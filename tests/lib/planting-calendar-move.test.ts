import { describe, expect, it } from "vitest";
import { clampMove, dragLimits, latestMove, moveText, startWord } from "@/lib/planting-calendar";
import type { PlantingRow } from "@/lib/planting-calendar";

const today = "2026-12-26";

function planting(over: Partial<PlantingRow> = {}): PlantingRow {
  return {
    id: "p1", crop_name: "Radish", variety: null, category: null, item_id: null, status: "planned",
    planting_stock: "seeds", sow_date: "2027-02-01", transplant_date: null, harvest_start: "2027-03-01",
    harvest_end: "2027-03-20", termination_date: null, days_to_maturity: 28, quantity: null, quantity_unit: null,
    location: null, location_place: null, location_quadrant: null, location_rows: null, notes: null, ...over,
  };
}

describe("latestMove", () => {
  it("lets a planting that is not sown go anywhere", () => {
    expect(latestMove(planting(), today)).toBe(Infinity);
  });
  it("keeps every step already done on or before today", () => {
    expect(latestMove(planting({ status: "planted", sow_date: "2026-12-16" }), today)).toBe(10);
    expect(latestMove(planting({ status: "growing", sow_date: "2026-11-20", transplant_date: "2026-12-20" }), today)).toBe(6);
    // Marked sown with a date still ahead: never pushed further, and not forced back either.
    expect(latestMove(planting({ status: "planted" }), today)).toBe(0);
  });
  it("does not move a pulled-out, cancelled or undated planting", () => {
    expect(latestMove(planting({ status: "terminated" }), today)).toBeNull();
    expect(latestMove(planting({ status: "cancelled" }), today)).toBeNull();
    expect(latestMove(planting({ sow_date: null, harvest_start: null, harvest_end: null }), today)).toBeNull();
  });
});

describe("dragLimits and clampMove", () => {
  const win = { start: "2027-01-01", end: "2027-06-30" };
  it("keeps a day of the bar inside the months on screen", () => {
    expect(dragLimits({ start: "2027-02-01", end: "2027-03-20" }, win, Infinity)).toEqual({ min: -78, max: 149 });
  });
  it("stops at the latest move when that comes first, and rounds to whole days", () => {
    const limits = dragLimits({ start: "2027-02-01", end: "2027-03-20" }, win, 5);
    expect(limits.max).toBe(5);
    expect(clampMove(9.2, limits)).toBe(5);
    expect(clampMove(2.6, limits)).toBe(3);
    expect(clampMove(-400, limits)).toBe(-78);
    expect(Object.is(clampMove(-0.2, limits), 0)).toBe(true);
  });
});

describe("wording", () => {
  it("names the bar's first day", () => {
    expect(startWord(planting())).toBe("Sow");
    expect(startWord(planting({ status: "planted" }))).toBe("Sown");
    expect(startWord(planting({ sow_date: null, transplant_date: "2027-02-01" }))).toBe("Transplant");
    expect(startWord(planting({ sow_date: null }))).toBe("Harvest");
  });
  it("says how far it moved", () => {
    expect([moveText(1), moveText(-12), moveText(0)]).toEqual(["1 day later", "12 days earlier", "same day"]);
  });
});
