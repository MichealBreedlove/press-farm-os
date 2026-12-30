import { seedOrderList } from "@/lib/planting-calendar/seed-order";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { checkSeedLots } from "@/lib/operations/seed-checks";
import type { SupplyData } from "@/lib/operations/reorder";

export function sampleSupplies(): SupplyData {
  return {
    today:"2026-12-29", rangeEnd:"2027-12-29",
    inventory:{
      stock:[
        { id:"00000000-0000-4000-8000-000000000021", revision:1, name:"Potting mix", category:"Supply",
          site:"greenhouse", unit:"bags", quantity:2, threshold:3, target:8, history:[
            { action:"create", at:"2026-12-28T19:00:00Z", actor:"Practice manager", previous:0, after:2,
              site:"greenhouse", threshold:3, target:8 },
          ] },
        { id:"00000000-0000-4000-8000-000000000022", revision:1, name:"Drip tape", category:"Supply",
          site:"farm", unit:"rolls", quantity:5, threshold:2, target:6, history:[] },
      ],
      seeds:[{ id:"lot", name:"Red Frills Mustard · 2026", unit:"seeds", quantity:80, low:true }],
    },
    plan:[
      { key:"mustard", itemId:"mustard", crop:"Red Frills Mustard", variety:null,
        earliestSow:"2027-01-12", plantingIds:["row"], seedsNeeded:200, toOrder:120, otherVarieties:0,
        uncounted:[], onHandSeeds:80, onHand:[{amount:80,unit:"seeds",lots:1}] },
    ],
  };
}


export function sampleLotReview(): SupplyData {
  const data=sampleSupplies();
  data.inventory.seeds.push(
    {id:"empty",itemId:"pea",name:"Peas · Field Green",variety:"Field Green",status:"exhausted",
      quantity:0,unit:"g",low:false},
    {id:"delivery",itemId:"tomato",name:"Tomato · Amber Drop",variety:"Amber Drop",status:"active",
      quantity:240,unit:"seeds",low:false,checkDelivery:true},
    {id:"compare",itemId:"lettuce",name:"Lettuce · Ruby Wave",variety:"Ruby Wave",status:"active",
      quantity:40,unit:"g",low:false},
  );
  const bed:PlantingRow={
    id:"mustard-row",item_id:"mustard",crop_name:"Red Frills Mustard",variety:null,
    category:"greens",status:"planned",planting_stock:"seeds",sow_date:"2027-01-12",
    transplant_date:null,harvest_start:null,harvest_end:null,termination_date:null,
    days_to_maturity:null,quantity:1,quantity_unit:"rows",bed_feet:null,location:null,
    location_place:"farm",location_quadrant:1,location_rows:"2",notes:null,
  };
  const lettuce:PlantingRow={...bed,id:"early",item_id:"lettuce",crop_name:"Leaf lettuce",
    variety:"Ruby Wave (red)",sow_date:"2027-01-18",transplant_date:"2027-02-15",
    quantity:90,quantity_unit:"plants",location_rows:"4-5"};
  const records=[
    bed,lettuce,
    {...lettuce,id:"late",sow_date:"2027-02-08",transplant_date:"2027-03-08",quantity:36,bed_feet:12,location_rows:"6"},
    {...lettuce,id:"cherry-row",item_id:"cherry",crop_name:"Tomatoes",variety:"Amber Drop",
      quantity:72,location_quadrant:2,location_rows:"5-8",transplant_date:"2027-03-15"},
    {...bed,id:"logged",crop_name:"Parsley",item_id:"parsley",sow_date:"2026-12-27",location_rows:"8"},
  ];
  const catalog=new Map([
    ["mustard",{name:bed.crop_name,seeds_per_row_ft:8,seeds_per_cell:null}],
    ["lettuce",{name:"Lettuce",seeds_per_row_ft:null,seeds_per_cell:1}],
    ["cherry",{name:"Cherry tomato",seeds_per_row_ft:null,seeds_per_cell:null}],
    ["parsley",{name:"Parsley",seeds_per_row_ft:12,seeds_per_cell:null}],
  ]);
  data.reviews=[{id:"prior",name:"Lettuce · Ruby Wave",date:"2026-12-28",where:"Q1 R9",
    reason:"No seed use recorded for the selected lot.",lots:[{id:"compare",name:"Lettuce · Ruby Wave"}]}];
  data.inventory.seeds[0].itemId="mustard";
  data.plan=seedOrderList(records,catalog,data.inventory.seeds.map(lot=>({
    id:lot.id,itemId:lot.itemId??null,variety:lot.variety??null,onHand:lot.quantity??0,
    unit:lot.unit,status:lot.status??"active",packedForYear:null,
  })),{quadrants:{1:{rows:12,rowFeet:25},2:{rows:10,rowFeet:28}}},
    {start:"2026-12-15",end:data.rangeEnd},new Set(["logged"]))
    .map(line=>checkSeedLots(line,data.inventory.seeds));
  return data;
}
