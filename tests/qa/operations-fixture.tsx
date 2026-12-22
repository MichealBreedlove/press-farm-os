import React from "react";
import Operations from "@/app/admin/operations/Operations";
import { demoCosts } from "../operations-cost-fixture";
import { demoInventory } from "../operations-inventory-fixture";
import { demoCrew, demoPlant } from "../operations-crew-fixture";

export function OperationsDemo({ offline }: { offline: boolean }) {
  const today = "2026-12-21";
  return <Operations today={today} preview
    crew={offline ? null : demoCrew(today)}
    costs={offline ? null : demoCosts(today)}
    inventory={offline ? null : demoInventory()}
    places={offline ? null : {
      fields:[{...demoPlant(today),location_place:"farm",status:"growing"}], boxes:[{id:"a",name:"Herb box",location:"Understudy near PRESS"}],
      boxCrops:[{box_id:"a",name:"Greek basil"}], trays:[{status:"blackout",location:"Shelf A"}],
    }}
    weather={offline ? [] : [{town:"Yountville", days:[{day:today,low:32,high:65,rain:0.4,gust:20}]}]}
  />;
}
