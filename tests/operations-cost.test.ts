import { describe, expect, it } from "vitest";
import { costFigures, costKey, costMonths, cropCosts, parseAllocation, type CostLine } from "../src/lib/operations/costs";
import { demoCosts } from "./operations-cost-fixture";

const items = [{id:"a",name:"Basil"}, {id:"b",name:"Anise"}];
function line(id:string, date:string, value:number|null, status = "finalized"): CostLine {
  return {id,item_id:"a",line_total:value,deliveries:{status,delivery_date:date}};
}
const allocation = { labor:20, other:10, area:30 };
const saved = {key:costKey("2026-12","a"),value:JSON.stringify(allocation),updated_at:"2026-12-31T18:42:15Z"};

describe("Crop cost allocations", () => {
  it("uses Pacific calendar months across the year boundary, even on day one", () => {
    const report = demoCosts("2027-01-01");
    expect(report.months).toEqual(["2027-01","2026-12"]);
    expect(report.crops[0].periods["2027-01"].value).toBe(120);
    expect(report.crops[0].periods["2026-12"].value).toBe(80);
    expect(costMonths("2028-03-01")).toEqual(["2028-03","2028-02"]);
  });
  it("counts all delivery lines once and applies allocations only to their crop and month", () => {
    const data = cropCosts("2027-01-03",items,[
      line("1","2026-12-01",30,"logged"), line("2","2026-12-31",90), line("2","2026-12-31",90),
      line("3","2027-01-03",10), line("4","2027-01-04",999), line("5","2026-12-10",100,"cancelled"),
    ],[saved]);
    const row = data.crops[0];
    expect(row.periods["2027-01"]).toEqual({value:10,allocation:null,version:null});
    expect(costFigures(row.periods["2026-12"])).toEqual({direct:30,margin:90,percent:75,perFoot:4});
    expect(data.crops[1].periods["2026-12"].allocation).toBeNull();
  });
  it("preserves explicit zero or losses and does not infer area, revenue or missing costs", () => {
    const report = cropCosts("2027-01-03",items,[line("1","2026-12-31",90),line("2","2026-12-31",null)],[saved]);
    expect(costFigures(report.crops[0].periods["2026-12"]).margin).toBeNull();
    expect(costFigures({value:0,allocation:{...allocation,area:null},version:null})).toEqual({direct:30,margin:-30,percent:null,perFoot:null});
    expect(costFigures({value:5,allocation:{labor:0,other:0,area:null},version:null}).margin).toBe(5);
    expect(costFigures({value:5,allocation:null,version:null}).margin).toBeNull();
    expect(costFigures({value:0.3,allocation:{labor:0.1,other:0.2,area:null},version:null}).margin).toBe(0);
  });
  it("rejects malformed, unsafe or incomplete records", () => {
    for (const bad of [NaN,Infinity,1.123,-1,100000000,"",null]) expect(parseAllocation({...allocation, labor:bad})).toBeNull();
    expect(parseAllocation({...allocation,area:0})).toBeNull();
    expect(parseAllocation({labor:1,other:2})).toBeNull();
    expect(() => cropCosts("2026-12-01",items,[],[{...saved,value:"{}"}])).toThrow();
  });
});
