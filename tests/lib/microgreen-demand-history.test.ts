import { describe, it, expect } from "vitest";
import { suggestTargets, type DeliverySample } from "@/lib/microgreens/demand-history";

const crops = [{id:"pea",item_id:"a"}];
const sample = (delivery_date:string, quantity:number, changes:Partial<DeliverySample>={}): DeliverySample => ({
  item_id:"a", quantity, unit:"lg", is_bonus:false,
  deliveries:{restaurant_id:"press",status:"closed",delivery_date},...changes,
});

describe("microgreen delivery history",()=>{
  it("sums split lines by date and keeps units, kitchens, and delivery windows separate",()=>{
    expect(suggestTargets(crops,[
      sample("2026-12-06",1),sample("2026-12-06",2),sample("2026-12-14",2),
      sample("2026-12-07",10,{unit:"sm"}),sample("2026-12-07",99,{is_bonus:true}),
      sample("2026-12-08",2),sample("2026-12-10",2),sample("2026-12-11",5),sample("2026-12-19",6),
      sample("2026-12-07",99,{deliveries:{restaurant_id:"other",delivery_date:"2026-12-07",status:"logged"}}),
    ])).toEqual([ [1,2.5],[4,2],[6,5.5] ].map(([day_of_week,quantity])=>({
      crop_id:"pea",restaurant_id:"press",day_of_week,unit:"lg",dates:2,quantity,
    })));
  });
  it("never infers links or uses drafts, one-off dates, or ambiguous crops",()=>{
    const pair = [sample("2026-12-07",2),sample("2026-12-14",1)];
    expect(suggestTargets([{id:"other",item_id:null}],pair)).toEqual([]);
    expect(suggestTargets([...crops,{id:"other",item_id:"a"}],pair)).toEqual([]);
    expect(suggestTargets(crops,[pair[0],pair[0],sample("2026-12-14",3,{deliveries:{
      restaurant_id:"press",delivery_date:"2026-12-14",status:"draft",
    }})])).toEqual([]);
  });
});
