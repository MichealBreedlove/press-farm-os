import { describe, expect, it } from "vitest";
import { harvestSummary, practiceMeasurement, reconcile, type FieldRow, type Cut } from "@/lib/reconciliation";
import { practice, type ProduceData } from "@/lib/produce";
import { isMeasuredHarvest, MEASURED_PICK } from "@/lib/yield-capture/measurement";

const crop="00000000-0000-4000-8000-000000000001";
const today="2027-01-13";
const fields:FieldRow[]=["a","b","c"].map(id=>({
  id,item_id:crop,crop_name:"Mustard",variety:"Red",harvest_size:"full",status:"terminated",
  harvest_start:"2026-12-01",harvest_end:"2026-12-20",termination_date:"2026-12-21",
  location_place:"farm",location_quadrant:1,location_rows:"3,4",location:null,
  quantity:null,quantity_unit:null,bed_feet:10,
}));
const cuts:Cut[]=fields.map(({id},i)=>({
  id,planting_id:id,quantity:[6,10,14][i],unit:"lg",source:"manual",field_estimate:null,harvested_on:"2026-12-10",
}));
const stamp="2027-01-12T16:00:00Z";
const stock:ProduceData={
  today,since:"2027-01-07",
  crops:[{id:crop,name:"Mustard",unit_type:"lg,sm",yield_unit:null,is_archived:false}],
  balances:[],movements:[],
  harvested:[{item_id:crop,unit:"lg",quantity:11}],
  delivered:[{item_id:crop,unit:"lg",quantity:20},{item_id:crop,unit:"sm",quantity:2}],
};
const counted=practice(stock,{
  id:"00000000-0000-4000-8000-000000000002",item_id:crop,unit:"lg",
  revision:0,action:"count",quantity:8,note:"",
},stamp);
const used=practice(counted,{
  id:"00000000-0000-4000-8000-000000000003",item_id:crop,unit:"lg",
  revision:1,action:"use",quantity:2,note:"",
},stamp);

describe("harvest measurement and row yield",()=>{
  it("preserves corrected quantities, rejects checkmarks, and gives the estimate flag priority",()=>{
    expect(isMeasuredHarvest({source:"pick",field_estimate:false,notes:null})).toBe(true);
    expect(isMeasuredHarvest({source:"pick",field_estimate:null})).toBe(false);
    expect(isMeasuredHarvest({source:"pick",field_estimate:null,notes:MEASURED_PICK})).toBe(true);
    expect(isMeasuredHarvest({source:"pick",field_estimate:true,notes:MEASURED_PICK})).toBe(false);
    expect(isMeasuredHarvest({source:"manual",field_estimate:true})).toBe(false);
  });

  it("uses total planted feet and counts repeated cuts as one planting",()=>{
    const extra={...cuts[0],id:"more",quantity:3};
    const result=harvestSummary(today,fields,[...cuts,extra]);
    expect(result).toHaveLength(3);
    expect(result.find(h=>h.quantity===9)).toMatchObject({feet:20,measured:2,observations:3,rate:0.5});
    expect(harvestSummary(today,fields,[...cuts.slice(0,2),extra]).every(h=>h.rate===null)).toBe(true);
  });

  it("excludes estimates from totals and keeps incompatible observations out of the rate",()=>{
    const uncertain={...cuts[0],id:"pending",source:"pick",field_estimate:true,quantity:999};
    const result=harvestSummary(today,fields,[...cuts,uncertain]);
    expect(result.find(h=>h.estimates===1)).toMatchObject({quantity:6,measured:1,rate:null});
    for (const patch of [{status:"harvesting"},{variety:"Other"},{bed_feet:null}]) {
      expect(harvestSummary(today,[{...fields[0],...patch},...fields.slice(1)],cuts).every(h=>h.rate===null)).toBe(true);
    }
    expect(harvestSummary(today,fields,[...cuts,{...uncertain,unit:"sm",source:"manual",field_estimate:false}])
      .every(h=>h.rate===null)).toBe(true);
    expect(()=>harvestSummary(today,fields,[...cuts,cuts[0]])).toThrow();
  });
});

describe("reconciling recent stock",()=>{
  it("compares the same unit only and never treats a delivery as a withdrawal",()=>{
    const rows=reconcile(used);
    expect(rows.find(r=>r.unit==="lg")).toMatchObject({
      picked:11,delivered:20,used:2,stored:0,waste:0,balance:{amount:6},status:"ok",
    });
    expect(rows.find(r=>r.unit==="sm")).toMatchObject({status:"count",delivered:2,picked:0});
    expect(used.movements.map(m=>m.revision)).toEqual([2,1]);
  });
  it("flags conflicting reads, missing activity and discontinuities instead of proposing false corrections",()=>{
    const status=(x:ProduceData)=>reconcile(x).find(r=>r.unit==="lg")?.status;
    expect(status({...used,movements:[]})).toBe("check");
    expect(status({...used,balances:[]})).toBe("check");
    expect(status({...used,movements:[{...used.movements[0],before_qty:9},used.movements[1]]})).toBe("check");
    expect(status({...used,balances:[{...used.balances[0],amount:7}]})).toBe("check");
    expect(status({...used,movements:[],balances:[{...used.balances[0],updated_at:"2026-12-01T12:00:00Z"}]})).toBe("ok");
  });
  it("a manager recount resets the baseline and leaves unavailable references unknown",()=>{
    const recounted=practice(used,{
      id:"00000000-0000-4000-8000-000000000004",item_id:crop,unit:"lg",
      revision:2,action:"count",quantity:1.5,note:"Cooler count",
    },stamp);
    expect(reconcile({...recounted,harvested:null,delivered:null})[0])
      .toMatchObject({picked:null,delivered:null,status:"ok",balance:{amount:1.5},used:2});
  });
});

describe("reviewing unconfirmed picks",()=>{
  const recent:Cut={...cuts[0],id:"first",order_item_id:"o1",updated_at:stamp,source:"pick",field_estimate:true,
    notes:"Private note",harvested_on:today,order_items:{orders:{restaurants:{name:"Cafe"}}}};
  const other:Cut={...recent,id:"second",order_item_id:"o2",field_estimate:null};
  const harvests=harvestSummary(today,fields,[recent,other]);
  const produce={...stock,harvested:[],delivered:[]};

  it("keeps both kitchen lines but only requests one physical count, without leaking notes",()=>{
    expect(harvests[0].pending.map(p=>[p.id,p.kitchen])).toEqual([["first","Cafe"],["second","Cafe"]]);
    expect(JSON.stringify(harvests)).not.toContain("Private note");
    const rows=reconcile(produce,harvests);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({pending:2,picked:0,delivered:0,status:"count"});
    expect(rows[0].balance).toBeUndefined();
    const existing=reconcile(counted,harvests).filter(r=>r.unit==="lg");
    expect(existing).toHaveLength(1);
    expect(existing[0]).toMatchObject({pending:2,picked:11,balance:{amount:8},status:"ok"});
  });

  it("ignores old estimates for storage, including old cuts alongside a recent measured harvest",()=>{
    const history=harvestSummary(today,fields,[{...recent,harvested_on:"2027-01-06"},
      {...other,field_estimate:false},{...recent,id:"future",harvested_on:"2027-01-14"}]);
    expect(history[0]).toMatchObject({estimates:1,measured:1});
    expect(reconcile(produce,history)).toEqual([]);
    expect(reconcile(produce,harvestSummary(today,fields,[{...recent,harvested_on:stock.since}]))).toHaveLength(1);
  });

  it("keeps units separate, ignores invalid and archived catalog matches and leaves unavailable references unknown",()=>{
    const mix=harvestSummary(today,fields,[recent,{...other,unit:"sm"},{...other,id:"bad",unit:"box"}]);
    const result=reconcile({...produce,harvested:null},mix);
    expect(result.map(r=>r.unit)).toEqual(["lg","sm"]);
    expect(result.every(r=>r.picked===null)).toBe(true);
    expect(reconcile({...produce,crops:[]},mix)).toEqual([]);
    expect(reconcile({...produce,crops:[{...stock.crops[0],is_archived:true}]},mix)).toEqual([]);
  });

  it("changes only the chosen practice pick and reference total, never adds to cooler stock",()=>{
    const initial={produce,harvests};
    const measured=practiceMeasurement(initial,"second",2.5);
    expect(measured.harvests[0]).toMatchObject({measured:1,estimates:1,quantity:2.5,pending:[{id:"first"}]});
    expect(measured.produce.harvested).toEqual([{item_id:crop,quantity:2.5,unit:"lg"}]);
    expect(measured.produce.balances).toEqual([]);
    expect(measured.produce.movements).toEqual([]);
    expect(initial.harvests[0].estimates).toBe(2);
    expect(practiceMeasurement(measured,"second",8)).toBe(measured);
    expect(practiceMeasurement(measured,"first",0)).toBe(measured);
    expect(practiceMeasurement(measured,"first",1).produce.harvested?.[0].quantity).toBe(3.5);
  });

  it("shows saved field lengths without assuming complete rows, including separate corn lanes",()=>{
    const layout={quadrants:{1:{rows:12,rowFeet:25},3:{rows:13,rowFeet:25}}};
    const field={...fields[0],bed_feet:null};
    expect(harvestSummary(today,[field],[recent],layout)[0]).toMatchObject({rowLength:25,feet:null,rate:null});
    expect(harvestSummary(today,[field],[recent])[0].rowLength).toBeNull();
    for (const patch of [{location_rows:"14"},{location_place:"greenhouse"},{location_quadrant:3,location_rows:"Corn Field 3"}]) {
      expect(harvestSummary(today,[{...field,...patch}],[recent],layout)[0].rowLength).toBeNull();
    }
  });
});
