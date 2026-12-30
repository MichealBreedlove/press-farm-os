import { describe,it,expect } from "vitest";
import { addDays } from "@/lib/forecasting/dates";
import { ROTATION_DAYS } from "@/lib/planting-calendar/rotation";
import { sampleFieldGuide } from "@/lib/operations/field-guide";
import { groundLanes,indexGround,journalLane,readSoil,rotationCheck } from "@/lib/operations/field-journal";

const field=sampleFieldGuide();
const today=field.today;
const entry={id:"f0d355df-db98-40e6-89a6-70d1ba0bad76",row:"1-regular-1",day:today,
  ph:6.45,organic:3.5,notes:"Field sample"};
describe("soil history",()=>{
  it.each([
    {day:"2026-02-29"},{day:addDays(today,1)},{row:"1-corn-1"},{row:"3-corn-9"},
    {row:"1-regular-61"},{row:"21-regular-1"},{ph:"5"},{ph:15},{ph:NaN},{organic:100.1},{organic:-0.1},
    {ph:6.555},{notes:"x".repeat(401)},{ph:null,organic:null,notes:"   "},{id:"field_layout"},
  ])("rejects invalid observations %o",patch=>{
    expect(readSoil({...entry,...patch},today)).toBeNull();
  });
  it("allows zero, note-only, and single-metric observations without carrying forward a reading",()=>{
    expect(readSoil({...entry,organic:0,ph:null,notes:""},today)).toMatchObject({organic:0,ph:null});
    expect(readSoil({...entry,organic:null,ph:null,notes:"  drains slowly  "},today)?.notes).toBe("drains slowly");
    expect(readSoil({...entry,actor:"other",farm_id:"another"},today)).toEqual(entry);
  });
  it("keeps removed rows readable without redirecting a draft to a different row",()=>{
    const removed={...entry,id:"f0d355df-db98-40e6-89a6-70d1ba0bad77",row:"1-regular-3",day:addDays(today,-1)};
    const journal={entries:[removed,entry],families:{},past:[]};
    const reduced={...field,setting:{value:JSON.stringify({quadrants:{1:{rows:2,rowFeet:20},3:{rows:4,rowFeet:null}}})}};
    const before=indexGround(field,journal);
    expect(before.unmapped).toEqual([]);
    expect(journalLane(before.lanes,entry.row,removed.row)?.id).toBe(removed.row);
    const after=indexGround(reduced,journal);
    expect(after.unmapped).toEqual([removed]);
    expect(after.entries.get(entry.row)).toEqual([entry]);
    expect(journalLane(after.lanes,entry.row,removed.row)).toBeUndefined();
    expect(journalLane(after.lanes,entry.row)?.id).toBe(entry.row);
    const missing=indexGround({...field,setting:null},journal);
    expect(missing.unmapped).toEqual([entry,removed]);
    expect(journalLane(missing.lanes,entry.row,removed.row)).toBeUndefined();
  });
  it("orders independent row histories by sample day and never infers a layout",()=>{
    for (const setting of [null,{value:"broken"}]) expect(groundLanes({...field,setting})).toEqual([]);
    const {byRow,entries}=indexGround(field,{past:[],families:{},entries:[
      {...entry,day:"2026-11-01",row:"3-regular-1"},{...entry,row:"3-corn-1"},{...entry,row:"3-regular-1"},
    ]});
    expect(entries.get("3-regular-1")?.map(e=>e.day)).toEqual([today,"2026-11-01"]);
    expect(entries.get("3-corn-1")).toHaveLength(1);
    expect(byRow.get("3-regular-1")?.map(c=>c.name)).toEqual(["Golden Frills Mustard"]);
    expect(byRow.get("3-corn-1")?.map(c=>c.name)).toEqual(["Corn"]);
  });
});

describe("family review by field date",()=>{
  const old={...field.plantings[0],id:"old",item_id:"pepper",location_quadrant:1,location_rows:"1-2",
    crop_name:"Pepper",status:"terminated",sow_date:"2025-04-01",transplant_date:"2025-05-05",termination_date:"2025-09-15"};
  const other={...old,id:"other",item_id:"turnip",crop_name:"Turnip",sow_date:"2025-10-05",transplant_date:null,termination_date:"2025-12-20"};
  const families={pepper:"nightshade",turnip:"brassica"};
  it("sees through intervening crops, uses plant-out dates, and includes the exact two-year boundary",()=>{
    const {byRow}=indexGround(field,{past:[old,other,{...old,id:"cancel",status:"cancelled"},
      {...old,id:"outside",location_place:"greenhouse"}],families,entries:[]});
    const crops=byRow.get("1-regular-2")!;
    expect(crops.map(c=>c.start)).toEqual(["2025-10-05","2025-05-05"]);
    const boundary=addDays(old.termination_date,ROTATION_DAYS+1);
    expect(rotationCheck(crops,"nightshade",boundary).repeats.map(c=>c.id)).toEqual(["old"]);
    expect(rotationCheck(crops,"nightshade",addDays(boundary,1)).repeats).toEqual([]);
    expect(rotationCheck(crops,"nightshade",old.termination_date).conflicts).toHaveLength(1);
    expect(byRow.get("1-regular-3")).toEqual([]);
  });
  it.each(["growing","harvesting"])("requires confirmation for overdue %s crops even after two years",status=>{
    const {byRow}=indexGround({...field,plantings:[{...old,status}]},{past:[],families,entries:[]});
    const crops=byRow.get("1-regular-1")!;
    for (const offset of [1,ROTATION_DAYS+2]) {
      const day=addDays(old.termination_date,offset);
      const check=rotationCheck(crops,"nightshade",day);
      expect(check.repeats).toEqual([]);
      expect(check.incomplete.map(c=>c.id)).toEqual(["old"]);
      expect(rotationCheck(crops,"brassica",day).incomplete.map(c=>c.id)).toEqual(["old"]);
    }
    expect(rotationCheck(crops,"nightshade",old.termination_date).conflicts).toHaveLength(1);
  });
  it("keeps incomplete crops and future plans separate from confirmed rotation history",()=>{
    const {byRow,unplaced}=indexGround(field,{past:[
      {...old,termination_date:null},{...other,item_id:null},{...old,id:"new",status:"planned",termination_date:today},
      {...old,id:"future",sow_date:addDays(today,1),transplant_date:null,status:"planned",termination_date:null},
      {...old,id:"lost",location_rows:"unknown"},
    ],families,entries:[]});
    const result=rotationCheck(byRow.get("1-regular-1")!,"nightshade",today);
    expect(unplaced).toBe(1);
    expect(result.incomplete).toHaveLength(2);
    expect(result.conflicts.map(c=>c.id)).toEqual(["new"]);
    expect(result.repeats).toEqual([]);
  });
});
