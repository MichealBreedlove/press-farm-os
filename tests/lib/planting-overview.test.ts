import { describe, expect, it } from "vitest";
import { growingOverview } from "@/lib/planting-calendar/overview";

const today = "2026-12-20";
const row = (id: string, status: string | null, start = "2026-12-01", end = "2026-12-31") =>
  ({ id, status, harvest_start: start, harvest_end: end });

describe("growing overview", () => {
  it("never treats planned, terminated, cancelled or unknown crops as established or ready", () => {
    const overview = growingOverview([
      row("planned", "planned"), row("terminated", "terminated"), row("cancelled", "cancelled"),
      row("unknown", null), row("growing", "growing"), row("harvesting", "harvesting"),
    ], today);
    expect(overview.planned.map((p) => p.id)).toEqual(["planned"]);
    expect(overview.established.map((p) => p.id)).toEqual(["growing", "harvesting"]);
    expect(overview.harvesting.map((p) => p.id)).toEqual(["harvesting"]);
    expect(overview.expectedNow.map((p) => p.id)).toEqual(["growing"]);
  });
  it("keeps estimates distinct from explicitly marked harvesting and sorts future crops", () => {
    const overview = growingOverview([
      row("late", "planted", "2027-01-02", "2027-02-01"),
      row("soon", "growing", "2026-12-21", "2027-01-31"),
      row("already", "harvesting", "2027-01-01", "2027-02-01"),
      row("planned", "planned", "2026-12-21", "2027-01-31"),
      row("inclusive", "growing", today, today),
    ], today);
    expect(overview.comingSoon.map((p) => p.id)).toEqual(["soon", "late"]);
    expect(overview.expectedNow.map((p) => p.id)).toEqual(["inclusive"]);
    expect(overview.harvesting.map((p) => p.id)).toEqual(["already"]);
  });
});
