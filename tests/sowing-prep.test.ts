import { describe,expect,it } from "vitest";
import { sampleLotReview } from "@/app/admin/supplies/samples";
import { preparationRows, preparationTotals, preparationCsv, sowTarget } from "@/lib/planting-calendar/sowing-prep";
import { seedOrderCsv, seedOrderList, type SeedLot } from "@/lib/planting-calendar/seed-order";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { checkSeedLots } from "@/lib/operations/seed-checks";
import { reorderList, reorderCsv } from "@/lib/operations/reorder";

const data=sampleLotReview();
const today=data.today;
const base:PlantingRow={
  id:"first",crop_name:"Salad green",variety:"Spring",item_id:"leaf",category:"greens",
  status:"planned",planting_stock:"seeds",sow_date:"2027-01-08",transplant_date:null,
  harvest_start:null,harvest_end:null,termination_date:null,days_to_maturity:null,notes:"private growing notes",
  quantity:1,quantity_unit:"rows",bed_feet:null,location:null,location_place:"farm",location_quadrant:1,location_rows:"1",
};
const lot:SeedLot={id:"a",itemId:"leaf",name:"Spring lot A",variety:"Spring",onHand:40,unit:"seeds",status:"active",packedForYear:null};
const catalog=new Map([["leaf",{name:"Greens",seeds_per_row_ft:2,seeds_per_cell:null}]]);
const range={start:"2026-12-15",end:"2027-12-29"};
function plan(rows:PlantingRow[],lots=[lot],logged:string[]=[]) {
  return seedOrderList(rows,catalog,lots,{quadrants:{1:{rows:8,rowFeet:20}}},range,new Set(logged));
}
describe("sowings by date",()=>{
  it("retains plant targets, dates and field destinations when the seeding rate is missing",()=>{
    const rows=preparationRows(data.plan!,today,"next");
    expect(preparationTotals(rows)).toEqual({starts:162,feet:25,logged:0,missing:0});
    const cherry=rows.find(r=>r.line.itemId==="cherry")!;
    expect(cherry.sow).toMatchObject({name:"Tomatoes",where:"Q2 R5-8",date:"2027-01-18",transplant:"2027-03-15",
      target:"72 plants",starts:72,feet:null,seeds:null,reason:"no seeds per cell on the crop"});
    expect(cherry.line.toOrder).toBeNull();
    expect(sowTarget(cherry.sow)).toBe("72 starts");
    expect(preparationRows(data.plan!,today,"next","cherry tomato")).toEqual([cherry]);
    expect(preparationRows(data.plan!,today,"next","Q2 R5")).toEqual([cherry]);
    expect(preparationRows(data.plan!,today,"all","ruby wave")).toHaveLength(2);
    expect(preparationRows(data.plan!,today,"overdue")).toHaveLength(1);
  });
  it("limits by the sowing date on each planting through day 30, across the new year",()=>{
    const lines=plan(["2026-12-28","2026-12-29","2027-01-27","2027-01-28"].map((d,i)=>({...base,id:String(i),sow_date:d})));
    expect(preparationRows(lines,today,"next").map(r=>r.sow.id)).toEqual(["1","2"]);
    expect(preparationRows(lines,today,"all")).toHaveLength(4);
    expect(preparationRows(lines,today,"overdue")[0].sow.id).toBe("0");
    expect(lines[0].seedsNeeded).toBe(160);
  });
  it("counts partial rows, respects separate corn lanes and keeps tray units distinct",()=>{
    const lines=plan([
      {...base,location_rows:"2-3",bed_feet:6,quantity:6,quantity_unit:"row_ft"},
      {...base,id:"corn",location_quadrant:3,location_rows:"Corn Field 1-8"},
      {...base,id:"tray",quantity:2,quantity_unit:"trays",transplant_date:"2027-02-10"},
      {...base,id:"backup",crop_name:"Salad (backup)"},
    ]);
    const rows=preparationRows(lines,today,"all");
    expect(rows).toHaveLength(3);
    expect(preparationTotals(rows)).toEqual({starts:0,feet:12,logged:0,missing:2});
    expect(sowTarget(rows.find(r=>r.sow.id==="tray")!.sow)).toBe("2 trays");
    expect(sowTarget(rows.find(r=>r.sow.id==="first")!.sow)).toBe("12 row ft");
    expect(lines[0].toOrder).toBeNull();
    expect(JSON.stringify(lines)).not.toContain("private growing notes");
  });
  it("exports only visible sowings and keeps targets separate from purchases",()=>{
    const rows=preparationRows(data.plan!,today,"all","ruby wave");
    const csv=preparationCsv(rows);
    expect(csv.split("\r\n")).toHaveLength(3);
    expect(csv).toContain("Leaf lettuce,Ruby Wave (red),Lettuce,Tray start,Q1 R6,2027-03-08,36 plants,36,,36");
    expect(csv).not.toContain("Amber Drop");
    expect(preparationCsv(preparationRows(plan([{...base,crop_name:" =bad"}]),today,"next"))).toContain("'=bad");
  });
});

describe("assigned packets and existing seed use",()=>{
  it("reserves chosen lots before earlier flexible and named plantings",()=>{
    const lines=plan([{...base,id:"early",sow_date:"2027-01-02"},{...base,seed_id:"a"},
      {...base,id:"any",variety:null,bed_feet:5}],[lot,{...lot,id:"b",onHand:45}]);
    expect(lines.find(l=>l.assigned)).toMatchObject({assigned:{id:"a",label:"Spring lot A"},toOrder:0,onHandSeeds:40});
    expect(lines.find(l=>l.earliestSow==="2027-01-02")).toMatchObject({toOrder:0,onHandSeeds:45});
    expect(lines.find(l=>!l.variety)).toMatchObject({toOrder:5,onHandSeeds:5});
  });
  it("does not round a tiny conversion remainder up to an extra purchase",()=>{
    const rows=plan([{...base,seed_id:"a"},{...base,id:"next",bed_feet:5}],
      [{...lot,unit:"g",onHand:1,seedsPerUnit:50}]);
    expect(rows.map(l=>l.toOrder)).toEqual([0,0]);
    const short=plan([{...base,seed_id:"a"},{...base,id:"next",bed_feet:5.5}],
      [{...lot,unit:"g",onHand:1,seedsPerUnit:50}]);
    expect(short.find(l=>!l.assigned)?.toOrder).toBe(1);
  });
  it("requires a review for an unavailable, short, incompatible or unreceived assignment",()=>{
    for (const patch of [{status:"exhausted"},{status:"discarded"},{onHand:0},{onHand:10},
      {itemId:"other"},{variety:"Winter"},{checkDelivery:true},{unit:"g"},{id:"gone"}]) {
      const [result]=plan([{...base,seed_id:"a"}],[{...lot,...patch},{...lot,id:"b",onHand:1000}]);
      const checked=checkSeedLots(result,[]);
      expect(checked.assigned?.review).toBeTruthy();
      expect(checked.toOrder).toBeNull();
      expect(seedOrderCsv([checked])).toContain("compare by hand");
      const list=reorderList({seeds:[],stock:[]},[checked]);
      expect(list.seeds[0].amount).toBeNull();
      expect(reorderCsv(list)).toContain(checked.assigned!.review);
    }
  });
  it("flags a logged plan without deducting the same seed twice",()=>{
    const lines=plan([{...base,seed_id:"a"},{...base,id:"new"}],[lot],["first","first"]);
    expect(lines.find(l=>l.assigned)).toMatchObject({seedsNeeded:0,toOrder:null});
    expect(lines.find(l=>!l.assigned)).toMatchObject({seedsNeeded:40,onHandSeeds:40,toOrder:0});
    const rows=preparationRows(lines,today,"next");
    expect(preparationTotals(rows)).toMatchObject({feet:20,logged:1});
    expect(lot.onHand).toBe(40);
    expect(preparationCsv(rows)).toContain("Seed use logged");
  });
  it("withholds combined buys when one of two planned rows was already logged",()=>{
    const [row]=plan([base,{...base,id:"repeat"}],[{...lot,onHand:10}],["first"]);
    expect(row).toMatchObject({seedsNeeded:40,toOrder:null,plantingIds:["first","repeat"]});
    expect(row.uncounted.map(u=>u.plantingId)).toEqual(["first"]);
  });
});
