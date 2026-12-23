import { describe, expect, it } from "vitest";
import { mapSections } from "@/lib/operations/field-map";
import { historyForMap, loadPlaces } from "@/lib/operations/places-server";
import type { Field, Places } from "@/lib/operations/places";
import { MEASURED_PICK } from "@/lib/yield-capture/measurement";
import { demoCrew, demoPlant } from "./operations-crew-fixture";

const today = "2026-12-21";
const field:Field = {...demoPlant(today), location_place:"farm", status:"growing", location_rows:"2-3, 3"};
const data:Places = {
  fields:[field], history:[], layout:{quadrants:{1:{rows:3,rowFeet:25},2:{rows:2,rowFeet:28}}},
  boxes:[{id:"a",name:"Box 1",location:"Understudy by PRESS"},{id:"b",name:"Box 1",location:"PRESS patio"}],
  boxCrops:[{box_id:"a",name:"Greek basil"},{box_id:"b",name:"Marigold"}],
  trays:[{status:"blackout",location:"Shelf A",crop:"Peas"},{status:"light",location:"shelf A ",crop:"Amaranth"}],
};
const crew = demoCrew(today);

describe("growing map",()=>{
  it("retains empty rows, a shared planting and only the jobs at each row",()=>{
    const work = [...crew.work,{...crew.work[0],id:"done",done:true},{...crew.work[0],id:"other",location_place:"press" as const}];
    const sections = mapSections(data,{...crew,work},"farm","");
    expect(sections.map(s=>s.name)).toEqual(["Quadrant 1","Quadrant 2"]);
    expect(sections[0].items.map(s=>[s.fields.length,s.tasks.length])).toEqual([[0,0],[1,0],[1,1]]);
    expect(sections[1].items[1]).toMatchObject({label:"Row 2",feet:28});
    expect(mapSections(data,crew,"farm","irrigation")[0].items.map(s=>s.label)).toEqual(["Row 3"]);
  });
  it("keeps sites separate even with the same label and shows named areas beyond the layout",()=>{
    expect(mapSections(data,crew,"press","basil")).toEqual([]);
    expect(mapSections(data,crew,"understudy","basil")[0].items[0].box?.id).toBe("a");
    const extra = {...field,location:"Orchard",location_quadrant:null,location_rows:null};
    const [group] = mapSections({...data,fields:[extra]},crew,"farm","orchard");
    expect(group.items[0].label).toBe("Orchard");
    expect(mapSections({...data,layout:null},crew,"farm","")[0].items.map(s=>s.label)).toEqual(["Row 2","Row 3"]);
  });
  it("finds a shelf by crop and only matches an exact named spot",()=>{
    const work = [{...crew.work[0],location_place:"greenhouse" as const,location_quadrant:null,location_rows:"Shelf A"}];
    const [group] = mapSections(data,{...crew,work},"all","amaranth");
    expect(group.items[0].trays).toHaveLength(2);
    expect(group.items[0].tasks).toEqual(work);
    const named = [{...work[0],location_place:"press" as const,location_rows:"Box 1"}];
    expect(mapSections(data,{...crew,work:named},"press","")[0].items[0].tasks).toEqual(named);
    expect(mapSections(data,{...crew,work:named},"understudy","")[0].items[0].tasks).toEqual([]);
  });
  it("shows measured history on finished rows, excluding checks and private notes",()=>{
    const old = {...field,status:"terminated",location_rows:"12",crop_name:"Beets"};
    const record = {field:old,harvested_on:today,quantity:4,unit:"lb",source:"pick",notes:null};
    const history = historyForMap([record,{...record,notes:MEASURED_PICK},{...record,source:"manual",notes:"private",unit:"ea"}]);
    expect(history[0].picks).toEqual([{day:today,quantity:4,unit:"lb"},{day:today,quantity:4,unit:"ea"}]);
    expect(JSON.stringify(history)).not.toContain("private");
    const [group] = mapSections({...data,history},crew,"farm","beets");
    expect(group.items[0]).toMatchObject({label:"Row 12",fields:[],history});
  });
  it("isolates history failure, filters foreign boxes and applies Pacific dates to tray harvests",async()=>{
    const records:Record<string,unknown[]> = {
      plantings:[field],planter_boxes:[data.boxes[0]],planter_box_plantings:data.boxCrops,
      microgreen_trays:[{id:"t",status:"light",location:"Rack B",batch:{planned_harvest_date:today,crop:{name:"Pea",variety:null}}}],
      microgreen_harvests:[{tray_id:"t",harvested_at:"2026-12-22T03:30:00Z",yield_oz:2,unit:"oz"},
        {tray_id:"t",harvested_at:"2026-12-22T08:00:00Z",yield_oz:4,unit:"oz"}],
    };
    const db = {from(table:string) {
      const q = { select:()=>q, eq:()=>q, in:()=>q, or:()=>q, gte:()=>q, lte:()=>q, not:()=>q, is:()=>q, order:()=>q,
        maybeSingle:()=>({data:null}), range:()=>({data:records[table] ?? [],error:table==="planting_harvests"}) };
      return q;
    }};
    const actual = await loadPlaces(db as unknown as Parameters<typeof loadPlaces>[0],"farm",today);
    expect(actual.history).toBeNull();
    expect(actual.fields).toHaveLength(1);
    expect(actual.boxCrops).toEqual([data.boxCrops[0]]);
    expect(actual.trays[0]).toMatchObject({crop:"Pea",picks:[{day:today,quantity:2,unit:"oz"}]});
    expect(actual.layout).toBeNull();
  });
});
