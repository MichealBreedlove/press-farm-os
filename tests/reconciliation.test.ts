import { describe, expect, it } from "vitest";
import { harvestSummary, reconcile, type FieldRow, type Cut } from "@/lib/reconciliation";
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
