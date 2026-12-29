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
