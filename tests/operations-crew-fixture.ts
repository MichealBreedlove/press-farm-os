import { buildCrew, type CrewData, type CrewTask } from "@/lib/operations/crew";
import { addDaysISO } from "@/lib/utils";
import type { PlantingRow } from "@/lib/planting-calendar/types";

export function demoPlant(today:string): PlantingRow {
  return {
    id:"p1", crop_name:"Carrots", variety:null, category:"roots", item_id:"item1", status:"growing",
    planting_stock:"seeds", sow_date:addDaysISO(today,-60), transplant_date:null, harvest_start:today,
    harvest_end:addDaysISO(today,14), termination_date:null, days_to_maturity:60, quantity:5, quantity_unit:"row_ft",
    location:null, location_place:"farm", location_quadrant:1, location_rows:"3", notes:null, tasks_on:true,
  };
}

export function demoTask(today:string): CrewTask {
  return {
    id:"task1", title:"Check irrigation", type:"maintenance", source:"manual", status:"open", due_date:today,
    assigned_to:"alex",assignee_ids:["alex"], location_place:"farm", location_quadrant:1, location_rows:"3",
    stage_group_id:null, stage_index:null, item_id:null, planting_id:null, planting_step:null, generator_key:null,
    microgreen_crop_id:null, microgreen_batch_id:null, completed_at:null, completed_by:null,
  };
}

export function demoCrew(today:string): CrewData {
  return buildCrew(today, [
    {id:"admin",name:"Farm owner",role:"admin"}, {id:"alex",name:"Alex",role:"harvester"},
  ], [demoTask(today)], [demoPlant(today)], []);
}
