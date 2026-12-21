import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/forecasting/dates";
import { forecastDemand, planDemand, type RequestLine } from "@/lib/planning/demand";
import { measuredRates } from "@/lib/planning/field-history";
import { balances, predictions, recipe } from "@/lib/planning/plan";
import { harvests, type Field, type Picked } from "@/lib/planning/supply";
import { MEASURED_PICK } from "@/lib/yield-capture/measurement";
import { basil, example, today } from "./qa/planning-fixture";

function line(week: number, qty: number, changes: Partial<RequestLine> = {}): RequestLine {
  return { day: addDays(today, week * 7), kitchen: "press", itemId: "basil", unit: "sm",
    variant: "", event: false, qty, short: 0, ...changes };
}

describe("conservative weekly planning", () => {
  it("holds back a weak repeat pattern without losing bookings or past shortages", () => {
    const lines = [line(-6, 20), line(-1, 20, {short: 3}), line(0, 2), line(0, 1, {event: true})];
    expect(forecastDemand(lines,today,1)[0].estimate).toBe(6);
    const result = predictions(lines,today);
    expect(result.forecast).toMatchObject([{ week: 0, estimate: 3, booked: 3, eventQty: 1, short: 3 }]);
    expect(result.score.withheld[0]).toBe(1);
    expect(result.bookings).toHaveLength(2);
  });
  it("caps a single spike, keeps quiet weeks and never shrinks actual requests", () => {
    const past = [line(-4,8),line(-3,8),line(-2,8),line(-1,800),line(-1,300,{event:true})];
    const result = planDemand([...past, line(1,9), line(1,2,{kitchen:"events"})],today,12);
    expect(result.forecast.map(d => [d.week,d.estimate])).toEqual([[0,4],[1,9],[2,4],[3,4],[1,2]]);
    expect(result.score.withheld[4]).toBe(1);
  });
  it("requires current demand and a matching prior season for long-range projections", () => {
    const season = [line(-50,10),line(-48,10)];
    expect(predictions(season,today).forecast).toEqual([]);
    const lines = [...season,line(-2,16),line(-1,16),line(-1,500,{variant:"Size small"})];
    const result = predictions(lines,today);
    expect(result.forecast.find(d => d.week === 4)).toMatchObject({estimate:4,seasonal:true,variant:""});
    expect(result.forecast.some(d => d.week === 9)).toBe(false);
  });
  it("replays identical cases for both models, charging misses and quiet weeks", () => {
    const data = [-8,-7,-6,-5,-4].map(w => line(w,8));
    // Past four weeks: actual 8,0,0,0. New 4,5,5,0. Old 4,5,5,5.
    // Both also missed a 6-pack request for a new item in the last week.
    const sample = [...data, line(-1,6,{itemId:"new"})];
    const { score } = planDemand(sample,today,12);
    expect(score).toMatchObject({samples:5,requested:2,matched:1,predicted:3});
    expect(score.errorPct).toBeCloseTo(100 * 20/14);
    expect(score.baselinePct).toBeCloseTo(100 * 25/14);
    const future = [...sample,line(-1,900,{event:true}),line(1,9000),line(-4,500,{kitchen:"events"})];
    expect(planDemand(future,today,12).score.errorPct).toBe(score.errorPct);
  });
  it("includes new pack units and reports false alarms without a percentage denominator", () => {
    const steady = Array.from({length:12}, (_,i) => line(i-12,500,{unit:"ea"}));
    const quiet = [-8,-7,-6,-5].map(w => line(w,4,{unit:"gb"}));
    const { score } = planDemand([...steady,...quiet,line(-1,1)],today,4);
    expect(score).toMatchObject({errorPct:50,baselinePct:50,requested:5,matched:4,
      silentUnits:1,silentPredictions:2,silentBaseline:3});
    expect(planDemand(quiet,today,4).score.errorPct).toBeNull();
  });
});

const active: Field = {
  id: "growing", crop_name: "Basil", item_id: "basil", variety: "Thai", status: "planted",
  location_place: "farm", harvest_start: today, harvest_end: "2026-12-27", termination_date: null,
  quantity: 5, quantity_unit: "row_ft", location_quadrant: 1, location_rows: "1", harvest_size:"full",
};
const finished = ["first","second","third"].map(id => ({ ...active, id, status: "terminated",
  harvest_start:"2026-11-01", harvest_end:"2026-11-15", termination_date:"2026-11-15" }));
const records: Picked[] = finished.map((p,i) => ({
  planting_id:p.id, quantity:[5, 8, 400][i], unit:"sm", harvested_on:"2026-11-05",
  source:"pick", notes:MEASURED_PICK,
}));
records.push({ planting_id:"second", quantity:2, unit:"sm", harvested_on:"2026-11-08", source:"manual" });
const picked = (rows: Picked[]) => new Map(finished.map(p => [p.id,rows.filter(r => r.planting_id === p.id)]));
const noRate = { ...basil, yield_unit:null, yield_per_row_ft:null };

describe("measured production", () => {
  it("uses the median of independent complete plantings and caps remaining yield by picks", () => {
    const picks = [...records,{...records[0],planting_id:"growing",harvested_on:today,quantity:3}];
    const windows = harvests(today,[noRate],[active,...finished],{quadrants:{}},picks,[],[],[],new Set());
    expect(windows).toMatchObject([{ yields:{sm:7}, measured:{ unit:"sm", perFoot:2,plantings:3 } }]);
    const rows = balances({...example(),items:[noRate],windows},0);
    const small = rows.find(r => r.unit === "sm")!;
    expect(recipe(small,[]).rate).toBeNull(); // the order also specifies a colour
    expect(recipe({...small, demand:small.demand.filter(d => !d.variant)},[]).rate).toBe(2);
    expect(recipe({...small, demand:small.demand.map(d => ({ ...d, variant:"Size baby" }))},[]).rate).toBeNull();
    expect(recipe(rows.find(r => r.unit === "lg")!,[]).rate).toBeNull();
    expect(JSON.stringify(windows)).not.toContain(MEASURED_PICK);
  });
  it("does not learn from unchecked quantities, mixed units, out-of-window or partial crops", () => {
    for (const change of [{notes:null},{unit:"lg"},{harvested_on:"2026-11-16"},{quantity:0}]) {
      const grouped = picked(records.map((r,i) => i === 1 ? {...r,...change} : r));
      expect(measuredRates(today,finished,grouped)(active,undefined)).toBeUndefined();
    }
    for (const change of [{status:"harvesting"},{quantity_unit:"plants"},{termination_date:"2026-11-09"}]) {
      const amended = finished.map((p,i) => i === 0 ? {...p,...change} : p);
      expect(measuredRates(today,amended,picked(records))(active,undefined)).toBeUndefined();
    }
    expect(measuredRates(today,[finished[0],finished[0],finished[1]],picked(records))(active,undefined)).toBeUndefined();
  });
  it("keeps sites, varieties, sizes and packing units separate and respects catalog rates", () => {
    const lookup = measuredRates(today,finished,picked(records));
    expect(lookup({...active, location_place:"press"},"sm")).toBeUndefined();
    expect(lookup({...active, variety:"Lemon"},"sm")).toBeUndefined();
    expect(lookup({...active, harvest_size:"baby"},"sm")).toBeUndefined();
    expect(lookup(active,"lg")).toBeUndefined();
    const config = { ...basil, yield_per_row_ft:3 };
    const [w] = harvests(today,[config],[active,...finished],{quadrants:{}},records,[],[],[],new Set());
    expect(w.measured).toBeUndefined();
    expect(w.yields).toEqual({sm:15});
  });
  it("asks for confirmation when an order checkoff provided the picked quantity", () => {
    const [w] = harvests(today,[basil],[active],{quadrants:{}},[
      {planting_id: active.id,source:"pick",notes:null,unit:"sm",quantity:5,harvested_on:today},
    ],[],[],[],new Set());
    expect(w.yields).toEqual({});
    expect(w.check).toMatch(/Confirm/);
  });
});
