import React from "react";
import Operations from "@/app/admin/operations/Operations";
import { demoCosts } from "../operations-cost-fixture";
import { demoInventory } from "../operations-inventory-fixture";
import { demoCrew, demoPlant } from "../operations-crew-fixture";

export function OperationsDemo({ offline }: { offline: boolean }) {
  const today = "2026-12-21";
  const field = {...demoPlant(today),location_place:"farm" as const,status:"growing"};
  return <Operations today={today} preview
    crew={offline ? null : demoCrew(today)}
    costs={offline ? null : demoCosts(today)}
    inventory={offline ? null : demoInventory()}
    places={offline ? null : {
      fields:[field], boxes:[{id:"a",name:"Herb box",location:"Understudy near PRESS"}],
      boxCrops:[{box_id:"a",name:"Greek basil"}], trays:[{status:"blackout",location:"Shelf A",tray_label:"T-104",crop:"Red amaranth",picks:[]}],
      history:[{field,picks:[{day:today,quantity:4,unit:"lb"}]}],
      layout:{quadrants:{1:{rows:3,rowFeet:25},2:{rows:2,rowFeet:28}}},
    }}
    weather={offline ? [] : [{town:"Yountville", days:[{day:today,low:32,high:65,rain:0.4,gust:20}]}]}
  />;
}
