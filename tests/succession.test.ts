import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/forecasting/dates";
import { balances, predictions } from "@/lib/planning/plan";
import { fieldYields, fitRuns, repeatTarget, successionData, traySpace, type DatedField } from "@/lib/planning/succession";
import { example, today } from "./qa/planning-fixture";
import { demoPlant } from "./operations-crew-fixture";

const layout = {quadrants:{1:{rows:2,rowFeet:25},2:{rows:3,rowFeet:null}}};
const needed = new Set(["basil"]);
const field:DatedField = {...demoPlant(today), location_rows:"1",item_id:"basil",bed_feet:18};
const runs = [
  {sow:today,harvest:"2027-01-04",amount:20},
  {sow:"2027-01-04",harvest:"2027-01-18",amount:20},
];
function demand() {
  const data = example();
  const lines = [0,1,2].flatMap(i=>["press","understudy"].map(kitchen=>({
    day:addDays(today,i*7+2), kitchen, itemId:"basil", qty:5-i, short:0, variant:"", unit:"sm", event:false,
  })));
  const w = data.windows[0];
  return { ...data,...predictions(lines,today), windows:[{...w,end:addDays(today,20),yields:{sm:9}}] };
}

describe("space for successive sowings",()=>{
  it("allows partial rows and counts previous proposals through their last harvest, without mutating the plan",()=>{
    const space = successionData(today,layout,[field],[],needed);
    expect(space.rows).toHaveLength(2);
    const first = fitRuns(today,runs,14,space);
    expect(first[0].locations).toEqual([{label:"Q1 · Row 2",feet:20}]);
    expect(first[1].left).toBe(8);
    expect(fitRuns(today,runs,14,space)).toEqual(first);
    expect(fitRuns(today,runs,14)[0].left).toBe(20);
  });
  it("considers planned rows, same-day transitions and blocks unknown pull dates",()=>{
    const start = addDays(today,2);
    const planted = {...field,termination_date:start};
    const next = {...field,status:"planned",sow_date:start,bed_feet:7};
    const scenario = (days:number)=>successionData(today,layout,[planted,{...next,sow_date:addDays(start,days)}],[],needed);
    expect(fitRuns(today,[{...runs[0],amount:30}],14,scenario(0))[0].left).toBe(5);
    expect(fitRuns(today,[{...runs[0],amount:30}],14,scenario(1))[0].left).toBe(0);
    const unknown = successionData(today,layout,[{...field,location_rows:null}],[],needed);
    expect(unknown.unresolved).toBe(1);
    expect(fitRuns(today,runs,14,unknown)[0].left).toBe(20);
  });
  it("counts a sown transplant on the field date, then treats growing and uncertain records as occupied",()=>{
    const plant = {...field, status:"planted", sow_date:today, transplant_date:addDays(today,15),
      harvest_start:addDays(today,35), termination_date:addDays(today,42)};
    const spaceFor = (p:DatedField)=>successionData(today,layout,[p],[],needed);
    const opts = {onlyRow:"Q1 · Row 1"};
    const free = (p:DatedField)=>fitRuns(today,[runs[0]],1,spaceFor(p),opts)[0].left;
    expect(free(plant)).toBe(0);
    expect(free({...plant,transplant_date:addDays(today,14)})).toBe(13);
    expect(free({...plant,status:"growing"})).toBe(13);
    expect(free({...plant,sow_date:null})).toBe(13);
    expect(free({...plant,transplant_date:addDays(today,45)})).toBe(13);
  });
  it("checks consecutive transplant windows against one another including the last day",()=>{
    const space = successionData(today,layout,[],[],needed);
    const opts = {onlyRow:"Q1 · Row 1", indoorWeeks:1};
    const fit = (duration:number)=>fitRuns(today,runs,duration,space,opts);
    expect(fit(7).map(r=>[r.fieldStart,r.left])).toEqual([["2026-12-28",0],["2027-01-11",0]]);
    expect(fit(8)[1].left).toBe(15);
    expect(space.rows[0].holds).toEqual([]);
  });
  it("counts simultaneous trays, including the harvest day",()=>{
    expect(traySpace(today,runs)).toBe(40);
    expect(traySpace(today,[runs[0],{...runs[1],sow:"2027-01-05"}])).toBe(20);
  });
  it("offers site and pack specific evidence even without an active planting",()=>{
    const finished = [1,2,3].map(i=>({...field,id:String(i),status:"terminated",variety:"Thai",
      harvest_start:"2026-10-01",harvest_end:"2026-10-14",termination_date:"2026-10-15"}));
    const picks = finished.map((p,i)=>({planting_id:p.id,quantity:[18,36,400][i],source:"manual",unit:"sm",harvested_on:"2026-10-05"}));
    const row = balances(demand(),0)[0];
    const plan = successionData(today,layout,finished,picks,needed);
    expect(fieldYields(row,plan)).toMatchObject([{variety:"Thai",perFoot:2,plantings:3}]);
    expect(fieldYields({...row,unit:"lg"},plan)).toEqual([]);
    expect(fieldYields({...row,demand:row.demand.map(d=>({...d,variant:"Size baby"}))},plan)).toEqual([]);
    expect(fieldYields({...row,demand:row.demand.map(d=>({...d,variant:"Color green"}))},plan)).toEqual([]);
    expect(successionData(today,layout,finished,picks.slice(0,2),needed).yields).toEqual([]);
  });
});

describe("conservative repeat targets",()=>{
  it("uses the smallest recurring gap across kitchens and respects trials",()=>{
    const data = demand();
    const row = balances(data,0)[0];
    expect(repeatTarget(data,row,false,{})).toEqual({weeks:3,amount:3,first:"2026-12-23"});
    expect(repeatTarget(data,row,false,{"1/basil/sm":"7"})).toMatchObject({weeks:3,amount:1});
    expect(repeatTarget(data,row,false,{"1/basil/sm":"10"})).toBeNull();
    expect(repeatTarget({...data,windows:[]},row,false,{})).toBeNull();
  });
  it("never repeats a special event, treats estimates as opt-in and stops on a variant change",()=>{
    const data = demand();
    const row = balances(data,0)[0];
    const withEvent = {...data,forecast:data.forecast.map(d=>d.week===1?{...d,eventQty:4}:d)};
    expect(repeatTarget(withEvent,row,true,{})).toBeNull();
    const changed = {...data,forecast:data.forecast.map(d=>d.week===2?{...d,variant:"Size baby"}:d)};
    expect(repeatTarget(changed,row,false,{})).toMatchObject({weeks:2,amount:5});
    const estimates = {...data,forecast:data.forecast.map(d=>d.week===1?{...d,booked:0}:d)};
    expect(repeatTarget(estimates,row,false,{})).toBeNull();
    expect(repeatTarget(estimates,row,true,{})).toMatchObject({weeks:3,amount:3});
    expect(repeatTarget({...data,skipped:1},row,true,{})).toBeNull();
  });
});
