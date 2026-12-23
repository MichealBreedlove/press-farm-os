import { describe, expect, it } from "vitest";
import { balances, predictions } from "@/lib/planning/plan";
import { readiness, recentRequests } from "@/lib/planning/readiness";
import { harvests, type Field } from "@/lib/planning/supply";
import type { RequestLine } from "@/lib/planning/demand";
import { basil, example, today } from "../../qa/planning-fixture";

const line: RequestLine = {
  kitchen: "press", itemId: basil.id, unit: "sm", day: today, qty: 1,
  short: 0, event: false, variant: "",
};

describe("harvest advice", () => {
  it("uses the first at-risk date and sums every addition across kitchens and events", () => {
    const tomorrow = "2026-12-22";
    const lines = [line, { ...line, day: tomorrow, qty: 2 },
      { ...line, day: tomorrow, kitchen: "understudy", qty: 3 },
      { ...line, day: tomorrow, kitchen: "events", event: true, qty: 2 },
      { ...line, day: tomorrow }, { ...line, day: "2026-12-27" }];
    const data = { ...example(), ...predictions(lines.reverse(), today) };
    data.windows[0].yields.sm = 14;
    const row = balances(data, 0)[0];
    expect(row.booked).toBe(10);
    expect(row.status).toBe("Extra");
    const before = JSON.stringify(row);
    const check = readiness(data, row);
    expect(check.deadline).toMatchObject({ day: tomorrow, required: 9, available: 4, gap: 5 });
    expect(check.deadline?.kitchens.sort()).toEqual(["events", "press", "understudy"]);
    expect(JSON.stringify(row)).toBe(before);
  });

  it("keeps estimates apart from confirmed quantities and never invents missing supply", () => {
    const data = example();
    const rows = balances(data, 0);
    const sm = rows.find(r => r.unit === "sm")!;
    const lg = rows.find(r => r.unit === "lg")!;
    expect(readiness(data, sm)).toMatchObject({
      additional: 3, deadline: { required: 11, gap: 8, available: 3 }, history: { weeks: 4, quantity: 32, short: 8 },
    });
    expect(readiness(data, lg).deadline).toMatchObject({ required: 5, available: null, gap: null });
    expect(readiness(data, balances(data, 1)[0]).deadline).toBeNull();
    data.windows[0].yields.lg = 9;
    for (const row of balances(data, 0)) expect(readiness(data, row).deadline?.gap).toBeNull();
  });

  it("keeps fractional weight and counts trays only once on their ready date", () => {
    const data = { ...example(), ...predictions([
      { ...line, unit: "lbs", qty: 2.5 }, { ...line, day: "2026-12-22", unit: "lbs", qty: 1 },
    ], today) };
    data.windows = [{ ...data.windows[0], source: "Microgreens", yields: { lbs: 2.75 }, ready: today }];
    const check = () => readiness(data, balances(data, 0)[0]).deadline;
    expect(check()).toMatchObject({ day: "2026-12-22", available: 2.75, gap: 0.75, wholePacks: false });
    data.windows[0].ready = "2026-12-22";
    expect(check()).toMatchObject({ day: today, available: 0, gap: 2.5 });
  });

  it("uses full Pacific weeks including quiet weeks and excludes events and bookings", () => {
    const history = recentRequests([line, { ...line, day: "2026-10-26" }, { ...line, day: "2026-10-25" },
      { ...line, day: "2026-12-20" }, { ...line, day: "2026-12-19", short: 3 },
      { ...line, day: "2026-12-18", kitchen: "events" }, { ...line, day: "2026-12-17", event: true },
    ], today);
    expect(history).toEqual({ "basil/sm": { weeks: 2, quantity: 3, short: 1, last: "2026-12-20" } });
  });

  it("limits outdoor checks to the correct site, dates and pack without reducing harvest", () => {
    const data = example();
    const window = data.windows[0];
    const reading = { day: today, low: 31, high: 66, rain: 0, gust: 5 };
    data.weather = [{ town: "Yountville", days: [reading, { ...reading, day: "2026-12-20" }] },
      { town: "St. Helena", days: [{ ...reading, low: 44, rain: 1 }] }];
    const check = () => readiness(data, balances(data, 0).find(r => r.unit === "sm")!);
    const original = check().deadline;
    window.site = "farm";
    data.windows.push({ ...window, yields: { sm: 0 } });
    expect(check().weather).toEqual({ expected: 3, known: 1,
      alerts: [{ day: today, site: "farm", town: "Yountville", flag: "cold" }] });
    data.windows.pop();
    window.site = "understudy";
    expect(check().weather.alerts.map(a => a.flag)).toEqual(["rain"]);
    window.site = "greenhouse";
    expect(check().weather.expected).toBe(0);
    window.site = "press";
    data.weather = [];
    expect(check().weather).toEqual({ expected: 3, known: 0, alerts: [] });
    expect(check().deadline).toEqual(original);
  });

  it("compares matching measured yields without replacing a manager’s configured rate", () => {
    const field: Field = {
      id: "current", crop_name: basil.name, item_id: basil.id, variety: null, status: "growing",
      harvest_start: today, harvest_end: "2026-12-27", termination_date: null,
      location_place: "farm", bed_feet: 7, location_quadrant: null, location_rows: null,
      quantity: null, quantity_unit: null,
    };
    const fields = [field, ...["first", "second", "third"].map(id => ({ ...field, id, status: "terminated",
      harvest_start: "2026-11-01", harvest_end: "2026-11-07" }))];
    const picks = fields.slice(1).map((p, i) => ({ planting_id: p.id, quantity: [7, 21, 70][i],
      source: "manual", unit: "sm", harvested_on: "2026-11-05" }));
    const windows = (rate: number | null) => harvests(today, [{ ...basil, yield_per_row_ft: rate }],
      fields, { quadrants: {} }, picks, [], [], [], new Set());
    const data = example();
    data.windows = windows(2);
    expect(data.windows[0].yields.sm).toBe(14);
    expect(readiness(data, balances(data, 0).find(r => r.unit === "sm")!).yieldEvidence)
      .toMatchObject({ measured: 0, reference: { perFoot: 3, plantings: 3 } });
    expect(windows(null)[0]).toMatchObject({ measured: { perFoot: 3 }, yields: { sm: 21 } });
    picks[0].source = "pick";
    expect(windows(2)[0].reference).toBeUndefined();
  });
});
