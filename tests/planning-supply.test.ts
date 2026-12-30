import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/forecasting/dates";
import { balances, extendedHarvest, recipe, sowings, trySupply } from "@/lib/planning/plan";
import { harvests, portion, type Field, type Micro } from "@/lib/planning/supply";
import { basil, example, today } from "./qa/planning-fixture";

const field: Field = {
  id: "p", crop_name: "Basil", item_id: "basil", variety: null, status: "planted",
  harvest_start: "2026-12-14", harvest_end: "2026-12-27", termination_date: null,
  quantity: 10, quantity_unit: "row_ft", location_quadrant: 1, location_rows: "1,2",
};
const layout = { quadrants: {} };
const crop: Micro = {
  id: "m", item_id: "basil", name: "Basil", variety: null, is_active: true, ideal_harvest_day: 10,
  harvest_min_days: 8, harvest_max_days: 14, is_continuous_harvest: false, productive_life_days: null,
  yield_per_tray: { lg: 2, sm: 4 },
};

describe("field and tray supply", () => {
  it("uses planted row feet and the remaining portion, capped by actual picks", () => {
    const supply = (n: number) => harvests(today, [basil], [field], layout,
      [{ planting_id:"p", quantity:n, unit:"sm" }], [], [], [], new Set())[0];
    expect(supply(0).yields.sm).toBe(20);
    expect(supply(33).yields.sm).toBe(7);
    expect(supply(45).yields.sm).toBe(0);
    expect(portion(supply(0), today, today, "2026-12-23")).toBeCloseTo(3/7);
  });
  it("never turns plant counts, planned crops, missing rates or unlinked items into harvest", () => {
    const fields = [{...field, quantity:300, quantity_unit:"plants"}, {...field, status:"planned"},
      {...field,item_id:null},{...field,status:"terminated"},{...field,status:"cancelled"}];
    const result = harvests(today, [basil], fields, layout, [], [], [], [], new Set());
    expect(result).toHaveLength(3);
    expect(result.every(w => w.check && !Object.keys(w.yields).length)).toBe(true);
    expect(harvests(today,[{ ...basil, yield_per_row_ft:null }],[field],layout,[],[],[],[],new Set())[0].check).toMatch(/yield/);
  });
  it("does not rely on original tray counts or double count alternative units", () => {
    const batch = { id:"b", crop_id:"m", tray_count:30, sow_date:"2026-12-12", planned_blackout_end:null, planned_harvest_date:"2026-12-22" };
    const trays = ["lost","terminated","light","light","harvesting"].map((status,i) =>
      ({ id:String(i), status, batch_id:"b", terminated_at:null }));
    const windows = harvests(today, [basil], [], layout, [], [crop], [batch], trays, new Set(["3"]));
    expect(windows[0].yields).toEqual({ sm:4, lg:2 });
    expect(portion(windows[0],today,"2026-12-28","2027-01-03")).toBe(0);
    const rows = balances({ ...example(), windows },0);
    expect(rows.every(r => r.supply == null && r.reasons[0].includes("Divide"))).toBe(true);
  });
  it("protects shared stock and distinguishes a timing risk from an overall shortfall", () => {
    const data = example();
    data.windows[0].yields.sm = 18;
    const rows = balances(data, 0);
    const sm = rows.find(r => r.unit === "sm")!;
    expect(sm).toMatchObject({ booked:11, need:14, supply:18, status:"Extra" });
    expect(sm.reasons.join(" ")).toMatch(/timing/);
    expect(rows.find(r => r.unit === "lg")?.supply).toBeNull();
    expect(balances({ ...data, windows:[] }, 0).every(r => r.status === "Check")).toBe(true);
  });
  it("shows unallocated supply without assuming it is a free substitute", () => {
    expect(balances({ ...example(), forecast:[], bookings:[] },0)).toMatchObject([{ supply:9, need:0, status:"Extra" }]);
  });
  it("keeps an explicit trial of zero separate from an unknown yield or a stored estimate", () => {
    const row = balances(example(),0).find(r => r.unit === "lg")!;
    expect(row.supply).toBeNull();
    expect(trySupply(row,"0")).toMatchObject({status:"Short",supply:0});
    expect(trySupply(row,"5")).toMatchObject({status:"Even",supply:5});
    expect(trySupply(row,"5.25")).toMatchObject({status:"Extra",supply:5.25});
    for (const bad of ["-3","1e20","0.1234","","NaN"]) expect(trySupply(row,bad)).toBe(row);
    expect(row.supply).toBeNull();
  });
});

describe("suggested sowings", () => {
  const row = balances(example(),0).find(r => r.unit === "sm")!;
  it("accounts for indoor weeks and maintains the weekly rate during the final cycle", () => {
    const r = recipe({ ...row, item: { ...basil, sow_method:"transplant", indoor_start_weeks:2 } }, []);
    expect(r.days).toBe(35);
    expect(sowings("2027-01-25","sm",5,3,r)).toEqual([
      {sow:"2026-12-21",harvest:"2027-01-25",amount:5},
      {sow:"2027-01-04",harvest:"2027-02-08",amount:5},
    ]);
  });
  it.each([[1,14],[3,14],[3,10],[2,3],[2,7],[1,49]])(
    "covers %i weeks with a %i day harvest when projected back into weekly supply", (weeks, duration) => {
      const first = "2027-01-11";
      const catalog = { ...basil, harvest_window_days:duration };
      const runs = sowings(first,"sm",10,weeks,recipe({ ...row,item:catalog },[]));
      const fields = runs.map((run,i) => ({ ...field, id:"f"+i, quantity:run.amount, location_rows:"1",
        harvest_start:run.harvest, harvest_end:addDays(run.harvest,duration-1) }));
      const projections = harvests(today,[catalog],fields,layout,[],[],[],[],new Set());
      expect(projections.length).toBe(Math.ceil(weeks*7/duration));
      for (let week=0; week<weeks; week++) {
        const start = addDays(first,week*7);
        const expected = projections.reduce((sum,w) => sum + w.yields.sm * portion(w,today,start,addDays(start,6)),0);
        expect(expected).toBeGreaterThanOrEqual(10-1e-8);
      }
      const extension = extendedHarvest(first,weeks,duration);
      if (weeks*7 % duration === 0) expect(extension).toBeNull();
      else expect(extension).toContain(fields[fields.length-1].harvest_end);
    });
  it("plans whole trays by week across a year boundary", () => {
    expect(sowings("2027-01-03","sm",5,2,recipe(row,[crop]))).toEqual([
      {sow:"2026-12-24",harvest:"2027-01-03",amount:2},
      {sow:"2026-12-31",harvest:"2027-01-10",amount:2},
    ]);
  });
  it("declines invalid targets and unsupported packing units", () => {
    const r = recipe({ ...row, unit:"ea" }, [crop]);
    expect(sowings(today,"ea",5,1,r)).toEqual([]);
    for (const n of [0,-1,NaN,Infinity]) expect(sowings(today,"sm",n,2,recipe(row,[]))).toEqual([]);
    expect(sowings(today,"sm",5,2,{ ...r, rate:1, days:1.1 })).toEqual([]);
  });
});
