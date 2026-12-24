import { describe, expect, it } from "vitest";
import { costKey } from "@/lib/operations/costs";
import { fieldMoney, kitchens, margins, storageWaste, type Portion } from "@/lib/reports/field";

const day = "2026-12-17";
const delivery = {
  id: "1", delivery_date: day, restaurant_id: "a", restaurants: {name:"Kitchen"}, total_value: 10.05,
};
const line: Portion = {
  id: "1", item_id: "basil", items: {id:"basil", name:"Basil"},
  deliveries: {delivery_date:day, status:"logged"},
  unit:"bu", quantity:1, is_bonus:false, line_total:10.05,
};
const allocation = {
  key:costKey("2026-12","basil"), value:JSON.stringify({labor:8.02,other:5.03,area:2}), updated_at:day,
};

describe("farm production costs and use", () => {
  it("keeps kitchens separate even on the same day with identical names and preserves missing values", () => {
    const list = [delivery, {...delivery,id:"2",total_value:0.1}, {...delivery,id:"3",restaurant_id:"b",total_value:null}];
    expect(kitchens(list)).toEqual([
      {id:"a",name:"Kitchen",deliveries:2,days:1,value:10.15},
      {id:"b",name:"Kitchen",deliveries:1,days:1,value:null},
    ]);
    expect(fieldMoney(list, [], []).value).toBeNull();
    expect(kitchens(null)).toBeNull();
    expect(kitchens([])).toEqual([]);
  });

  it("shows a loss per square foot, includes extras once and keeps unpriced crops out of margin", () => {
    const extra = {...line,id:"2",is_bonus:true,line_total:1};
    const noCost = {...line,id:"3",items:{id:"radish",name:"Radish"},item_id:"radish"};
    const results = margins(day,[line,extra,extra,noCost],[allocation])!;
    expect(results.priced).toHaveLength(1);
    expect(results.priced[0]).toMatchObject({labor:8.02,inputs:5.03,direct:13.05,value:11.05,margin:-2,perFoot:-1});
    expect(results.missing).toEqual([{id:"radish",name:"Radish",value:10.05,direct:null}]);
    expect(margins(day,[{...line,line_total:null}],[allocation])?.missing[0].direct).toEqual(13.05);
    expect(margins(day,[line],null)).toBeNull();
  });

  it("keeps storage waste separate by crop and unit with decimal precision", () => {
    const entry = {id:"1",item_id:"a",quantity:0.1,unit:"lb",produce_balances:{item_name:"Basil"}};
    const loss = storageWaste([entry,{...entry,id:"2",quantity:0.2},{...entry,id:"3",unit:"bu",quantity:4},
      {...entry,id:"4",item_id:"b"}])!;
    expect(loss).toHaveLength(3);
    expect(loss.find(r => r.key === "a/lb")?.amount).toEqual(0.3);
    expect(storageWaste(null)).toBeNull();
    expect(storageWaste([])).toEqual([]);
  });
});
