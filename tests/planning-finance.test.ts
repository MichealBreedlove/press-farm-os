import { describe, expect, it } from "vitest";
import { estimateContribution, summarizeValue, type ValueDelivery, type ValueLine } from "@/lib/planning/finance";

const delivery = (id: string, date: string, value: number | null, status = "logged"): ValueDelivery =>
  ({ id, delivery_date: date, total_value: value, status });
const line = (id: string, unit: string, value: number | null, bonus = false): ValueLine =>
  ({ delivery_id: id, item_id: "basil", quantity: 2, unit, line_total: value, is_bonus: bonus });

describe("farm value", () => {
  it("uses two equal completed windows across daylight savings and omits cancelled, future and duplicate deliveries", () => {
    const report = summarizeValue("2026-03-30", [
      delivery("early", "2026-02-01", 500),
      delivery("first", "2026-02-02", 10),
      delivery("last", "2026-03-01", 20),
      delivery("one", "2026-03-02", 30),
      delivery("one", "2026-03-02", 30),
      delivery("two", "2026-03-29", 40, "finalized"),
      delivery("void", "2026-03-29", 500, "cancelled"),
      delivery("today", "2026-03-30", 500),
      delivery("later", "2026-04-01", 500),
    ], [], [
      { date: "2026-03-01", amount: 22, category: "seed" },
      { date: "2026-03-08", amount: 78.21, category: "labor" },
      { date: "2026-03-30", amount: 111, category: "labor" },
    ]);
    expect(report.current).toEqual({ start: "2026-03-02", end: "2026-03-29", delivered: 70, expenses: 78.21, difference: -8.21 });
    expect(report.previous).toEqual({ start: "2026-02-02", end: "2026-03-01", delivered: 30, expenses: 22, difference: 8 });
    expect(report.weeks.map(w => w.delivered)).toEqual([30, null, null, 40]);
    expect(report.weeks.map(w => w.expenses)).toEqual([78.21, null, null, null]);
  });

  it("counts extras once and keeps different package sizes separate", () => {
    const report = summarizeValue("2027-01-08", [
      delivery("previous", "2026-12-01", 5), delivery("new", "2027-01-01", 0.3),
    ], [
      line("previous", "lg", 5), line("new", "lg", 0.1), line("new", "sm", 0.2, true),
      line("new", "sm", 0, true), line("orphan", "ea", 200),
    ], []);
    expect(report.current.delivered).toBe(0.3);
    expect(report.crops).toEqual([{ itemId: "basil", value: 0.3, previous: 5, quantities: [["lg", 2], ["sm", 4]] }]);
  });

  it("distinguishes zero from missing data, suppressing partial comparisons", () => {
    const report = summarizeValue("2026-12-21", [delivery("a", "2026-12-20", null)], [
      line("a", "ea", 100), line("a", "ea", null),
    ], [{ date: "2026-12-20", amount: 0, category: "labor" }]);
    expect(report.current).toMatchObject({ delivered: null, expenses: 0, difference: null });
    expect(report.crops[0].value).toBeNull();
    expect(report.previous).toMatchObject({ delivered: null, expenses: null, difference: null });
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  it("requires a known value and a valid direct-cost estimate in dollars", () => {
    for (const invalid of ["", " ", "-4", "0.234", "1e5", "NaN", "1234567890", "Infinity"]) {
      expect(estimateContribution(22, invalid)).toBeNull();
    }
    expect(estimateContribution(null, "1")).toBeNull();
    expect(estimateContribution(17.11, "18.20")).toBe(-1.09);
    expect(estimateContribution(3, "0")).toBe(3);
  });
});
