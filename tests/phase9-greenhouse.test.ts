import { describe,expect,it } from "vitest";
import { greenhouseBatches, greenhouseCapacity, greenhouseDay, greenhouseWeeks, type GreenhouseRack } from "@/lib/planting-calendar/greenhouse";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { shelfOutlook,shelfPlan } from "@/lib/operations/shelves";

const today="2026-12-29";
const plant:PlantingRow={
  id:"a",crop_name:"Basil",variety:null,category:"herbs",item_id:"b",status:"planned",planting_stock:"seeds",
  sow_date:today,transplant_date:"2027-01-19",harvest_start:null,harvest_end:null,termination_date:null,
  days_to_maturity:null,quantity:76,quantity_unit:"plants",location:null,location_place:"farm",location_quadrant:null,location_rows:null,notes:null,
};
const rack:GreenhouseRack[]=[
  {shelves:2,dark:1,trays:2},
  {shelves:1,dark:0,trays:2,use:"holding"},
  {shelves:4,dark:4,trays:5,use:"spare"},
];
const micros={lit:1,dark:0,holding:1};
const rule={crop:["basil"],cells:50,extra:0.1,days:[14,42] as [number,number]};
const batches=greenhouseBatches([plant],[rule],{quadrants:{}});
const start=batches[0];

describe("daily greenhouse shelf plan",()=>{
  it("places known starts, microgreens and holding trays in their own spaces",()=>{
    const day=shelfPlan(rack,batches,micros,today);
    expect(day.needs).toEqual({lit:1,dark:2,holding:1});
    expect(day.free).toEqual({lit:1,dark:0,holding:1});
    expect(day.pending).toEqual([]);
    expect(day.shelves[0]).toMatchObject({rack:1,tier:1,stage:"Sprouting",items:[{label:"Basil",count:2}]});
    expect(day.shelves.filter(s=>s.stage==="Equipment").every(s=>!s.items.length)).toBe(true);
  });
  it("projects the transition to light and releases space on plant-out day",()=>{
    const outlook=shelfOutlook(rack,batches,micros,today);
    expect(outlook).toHaveLength(42);
    expect(outlook.find(d=>d.over)).toMatchObject({date:"2027-01-05",over:1});
    expect(outlook.filter(d=>d.over)).toHaveLength(14);
    expect(shelfPlan(rack,batches,micros,"2027-01-05").pending).toEqual([{stage:"Lit",count:1,label:"Basil"}]);
    expect(shelfPlan(rack,batches,micros,plant.transplant_date!).free).toMatchObject({dark:2,lit:1});
  });
  it("uses free lights for spillover only after growing trays, keeping ready trays separate",()=>{
    const d=shelfPlan(rack,batches,{lit:1,dark:1,holding:3},today);
    expect(d.pending).toEqual([{stage:"Holding",count:1,label:"Microgreens ready to harvest"}]);
    expect(d.free).toEqual({lit:0,dark:0,holding:0});
    expect(d.shelves[1].items).toEqual([{label:"Microgreens",count:1},{label:"Basil (sprouting)",count:1}]);
  });
  it("shares partial trays only across the same cell size and sowing day",()=>{
    const a={...start,sowCells:10};
    const b={...a,label:"Other"};
    const c={...a,label:"Later",sow:"2026-12-30"};
    const d={...a,label:"Small cells",rule:{...rule,cells:100}};
    expect(greenhouseDay([a,b,c,d],"2026-12-30").dark).toBe(3);
    const weeks=greenhouseWeeks([a,b,c,d],today,{lit:1,dark:1});
    expect(weeks[0]).toMatchObject({dark:3,over:1});
  });
  it("flags unknown quantities and uses standing tray counts when supplied",()=>{
    const unknown={...start,sowCells:null,rule:null};
    expect(shelfPlan(rack,[unknown],null,today).unknown).toEqual(["Basil"]);
    expect(shelfPlan(rack,[unknown],null,today).needs.holding).toBeNull();
    expect(shelfPlan(rack,[{...unknown,traysNow:5}],null,today).pending[0].count).toBe(1);
  });
  it("keeps potted starts under lights and releases outside pots",()=>{
    const pots={date:"2027-01-04",inch:4,count:13,outside:false};
    expect(greenhouseDay([{...start,pots}],pots.date).lit).toBe(2);
    expect(greenhouseDay([{...start,pots:{...pots,outside:true}}],pots.date)).toMatchObject({outside:13,lit:0,dark:0});
  });
});

describe("standing greenhouse trays",()=>{
  const tray:PlantingRow={...plant,id:"tray",status:"planted",location_place:"greenhouse",
    quantity:6,quantity_unit:"trays",transplant_date:null};
  const starts=(rows:PlantingRow[])=>greenhouseBatches(rows,[rule],{quadrants:{}});
  const capacity=(rows:PlantingRow[])=>greenhouseCapacity(rows,starts(rows),today);

  it("reserves standalone trays in both projections without inventing calendar starts",()=>{
    const rows=[tray,{...tray,id:"off",status:"cancelled"},{...tray,id:"done",status:"terminated"}];
    expect(starts(rows)).toEqual([]);
    const all=capacity(rows);
    expect(shelfPlan(rack,all,null,today).needs.dark).toBe(6);
    expect(shelfPlan(rack,all,null,today).pending[0].count).toBe(2);
    const days=shelfOutlook(rack,all,null,today);
    expect(days[41]).toMatchObject({over:4,unknown:1});
    expect(greenhouseWeeks(all,today,{lit:2,dark:2})[1]).toMatchObject({lit:6,over:4});
    expect(tray.transplant_date).toBeNull();
  });

  it("releases on a known exit, uses lights for missing sow dates and flags missing quantities",()=>{
    const all=capacity([{...tray,sow_date:null,termination_date:"2027-01-03"}]);
    expect(greenhouseDay(all,today).lit).toBe(6);
    expect(greenhouseDay(all,"2027-01-03")).toMatchObject({lit:0,unknown:[]});
    expect(greenhouseDay(capacity([{...tray,quantity:null}]),today).unknown).toHaveLength(1);
    expect(greenhouseDay(capacity([{...tray,sow_date:"2027-01-01"}]),today).dark).toBe(0);
  });

  it("only claims a matching variety and releases its trays on that row's transfer day",()=>{
    const a={...plant,variety:"Thai",transplant_date:"2027-01-10"};
    const b={...plant,id:"b",variety:"Lemon"};
    for(const rows of [[a,b],[b,a]]) {
      const all=capacity([...rows,{...tray,variety:"lemon"}]);
      expect(all).toHaveLength(2);
      expect(all.find(x=>x.traysNow)?.plantingIds).toEqual(["b"]);
      expect(greenhouseDay(all,today).dark).toBe(8);
      expect(greenhouseDay(all,"2027-01-10").lit).toBe(6);
      expect(greenhouseDay(all,"2027-01-19").lit).toBe(0);
    }
  });

  it("keeps conflicting IDs and ambiguous destinations separate, even with equal dates",()=>{
    const other={...plant,id:"other",variety:"Thai"};
    expect(greenhouseDay(capacity([plant,other,tray]),today).dark).toBe(10);
    const unmatched={...tray,item_id:"different",transplant_date:plant.transplant_date};
    expect(greenhouseDay(capacity([plant,unmatched]),today).dark).toBe(8);
    expect(greenhouseDay(capacity([plant,tray]),today).dark).toBe(6);
    const later={...plant,id:"later",transplant_date:"2027-01-25"};
    const dated={...tray,transplant_date:later.transplant_date};
    expect(capacity([plant,later,dated]).find(b=>b.traysNow)?.plantingIds).toEqual(["later"]);
  });
});
