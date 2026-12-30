"use client";

import { useState } from "react";
import ShelfPlan from "@/app/admin/crop-plan/ShelfPlan";
import { Room } from "@/app/admin/crop-plan/GreenhouseView";
import Purchases from "@/app/admin/supplies/Purchases";
import { packetKey } from "@/lib/operations/seed-purchases";
import { greenhouseBatches, type GreenhouseRack } from "@/lib/planting-calendar/greenhouse";
import { seedOrderList } from "@/lib/planting-calendar/seed-order";
import type { PlantingRow } from "@/lib/planting-calendar/types";

const today="2026-12-29";
const layout={quadrants:{1:{rows:6,rowFeet:25}}};
const basil:PlantingRow={
  id:"field",item_id:"basil",crop_name:"Basil",variety:null,category:"herbs",status:"planned",
  planting_stock:"seeds",sow_date:today,transplant_date:"2027-01-19",quantity:76,quantity_unit:"plants",bed_feet:19,
  location_place:"farm",location_quadrant:1,location_rows:"2",location:null,notes:null,days_to_maturity:null,
  harvest_start:null,harvest_end:null,termination_date:null,
};
const batches=greenhouseBatches([basil],[{crop:["basil"],cells:50,extra:0.1,days:[14,28]}],layout);
const microgreens={lit:1,dark:0,holding:1};
const beds:PlantingRow[]=[
  {...basil,id:"first",item_id:"mustard",crop_name:"Mustard",sow_date:"2027-01-03",transplant_date:null,
    quantity:6,quantity_unit:"row_ft",bed_feet:6,location_rows:"3"},
  {...basil,id:"next",item_id:"mustard",crop_name:"Mustard",sow_date:"2027-01-13",transplant_date:null,
    quantity:14,quantity_unit:"row_ft",bed_feet:14,location_rows:"4"},
  {...basil,id:"check",item_id:"leaf",crop_name:"Lettuce",sow_date:"2027-01-14",quantity:58,location_rows:"5"},
];
const lines=seedOrderList(beds,new Map([
  ["mustard",{name:"Mustard",seeds_per_cell:null,seeds_per_row_ft:10}],
  ["leaf",{name:"Lettuce",seeds_per_cell:null,seeds_per_row_ft:null}],
]),[{id:"packet",itemId:"mustard",variety:null,onHand:80,unit:"seeds",status:"active",packedForYear:null}],
  layout,{start:today,end:"2027-12-29"});
const book={[packetKey("mustard",null)]:{vendor:"Sample supplier",seeds:50,days:7,cents:320}};

export default function GreenhouseSample(){
  const [racks,setRacks]=useState<GreenhouseRack[]>([
    {shelves:2,dark:1,trays:2},{shelves:1,dark:0,trays:2,use:"holding"},
  ]);
  const props={batches,racks,microgreens,todayIso:today};
  return <div className="space-y-4">
    <p className="text-sm">The sample greenhouse has 76 planned basil starts. They need two trays under lights after a week of sprouting. Try a larger rack, then compare the mustard packet deadlines.</p>
    <ShelfPlan {...props}/>
    <Room {...props} practice year={2026} onSaved={setRacks}/>
    <Purchases lines={lines} today={today} initial={book} practice/>
  </div>;
}
