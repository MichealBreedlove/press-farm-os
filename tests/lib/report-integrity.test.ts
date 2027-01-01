import { expect, it } from "vitest";
import { reportRows, digestWindow, measure, IncompleteReport } from "@/lib/reports/complete";
import { aggregateItemPerformance } from "@/lib/reports/item-performance";

it("gets every shift and refuses a partial report on a page fault", async () => {
  const rows = Array.from({ length: 1005 }, (_, i) => i);
  const result = await reportRows(async (lo, hi) => ({ data: rows.slice(lo, hi + 1), error: null }));
  expect(result.data).toEqual(rows);
  await expect(reportRows(async (lo, hi) => lo === 0
    ? { data: rows.slice(lo, hi + 1), error: null }
    : { data: [], error: "offline" })).rejects.toBeInstanceOf(IncompleteReport);
});

it("keeps unlike measures separate in either order", () => {
  const base = { delivery_id: "d", items: { id: "b", name: "Basil", unit_type: "lb,bu", is_archived: false },
    deliveries: { delivery_date: "2026-12-28" } };
  const rows = [{ ...base, unit: "lb", unit_price: 10, quantity: 2, line_total: 20 },
    { ...base, unit: "bu", unit_price: 11, quantity: 3, line_total: 33 }];
  for (const input of [rows, [...rows].reverse()]) {
    const groups = aggregateItemPerformance(input);
    expect(Object.fromEntries(groups.map(r => [r.unit, r.totalQuantity]))).toEqual({ LB: 2, BU: 3 });
    expect(groups.reduce((s,r) => s + r.totalRevenue, 0)).toBe(53);
    expect(new Set(input.map(row => measure({ ...row, item_id: "b" }).key)).size).toBe(2);
  }
});

it("summarizes seven closed Pacific dates with no overlap across DST", () => {
  expect(digestWindow(new Date("2026-03-09T15:00:00Z"))).toEqual({ start: "2026-03-02", end: "2026-03-08" });
  expect(digestWindow(new Date("2026-03-16T15:00:00Z"))).toEqual({ start: "2026-03-09", end: "2026-03-15" });
});
