import { describe,expect,it } from "vitest";
import { aggregateHarvest, harvestRemainder, harvestRestaurantPortion } from "@/lib/harvest";
import { changedPortions,pendingChecks,showChanges,storageKey,validChange,type Change } from "@/lib/field/change";
import { buildHandoffs, applyToParcels, mayMark } from "@/lib/field/handoffs";
import { sheetRevision } from "@/lib/field/revision";

const id = (n:number) => "00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const date="2026-12-22";
function line(n:number,qty:number) {
  return {id:id(n),quantity_requested:qty,quantity_fulfilled:null,unit_type:"lbs",is_shorted:false,
    availability_item:{item:{id:id(55),name:"Sungold",category:"fruit_veg",unit_type:"lbs"}}};
}
const press = {id:id(7),status:"submitted",restaurant:{id:id(8),name:"PRESS"},order_items:[{...line(1,8),pick_credit:5}]};
const under = {id:id(9),status:"submitted",restaurant:{id:id(10),name:"Understudy"},order_items:[line(2,2)]};
const categories=aggregateHarvest([press,under]).categories;
const row=categories[0].rows[0];
const portion=harvestRestaurantPortion(row,id(8))!;
const check:Change = {actor:id(100),date,token:id(101),stage:"pick",checked:true,lines:changedPortions(portion,true)};
const undo:Change = {...check,checked:false,token:id(102),lines:[{...check.lines[0],version:check.token}]};

describe("quantity and device checks",()=>{
  it("only queues one unresolved kitchen and keeps prior credit on undo",()=>{
    expect(check.lines).toEqual([{qty:8,version:null,id:id(1),bonus:false}]);
    expect(harvestRemainder(portion)).toEqual({picked:5,remaining:3});
    const accepted = showChanges(categories,[check])[0].rows[0];
    expect(harvestRemainder(accepted)).toEqual({picked:8,remaining:2});
    expect(changedPortions(accepted,true).map(l=>l.id)).toEqual([id(2)]);
    expect(harvestRemainder(showChanges(categories,[check,undo])[0].rows[0])).toEqual({picked:5,remaining:5});
    expect(harvestRemainder(row)).toEqual({picked:5,remaining:5});
  });
  it("does not apply stale checks after quantity, version or lock changes",()=>{
    for (const input of [{quantity_requested:10},{field_version:id(12)},{packed_at:"then"},{received_at:"then"}]) {
      const actual = aggregateHarvest([{...press, order_items:[{...line(1,8),...input}]}]);
      expect(showChanges(actual.categories,[check])[0].rows[0].resolvedLineCount).toBe(0);
    }
    expect(changedPortions(aggregateHarvest([{...press,locked:true}]).categories[0].rows[0],true)).toEqual([]);
  });
  it("ignores unrelated accounts and isolates malformed storage entries",()=>{
    const other = {...check,actor:id(99),time:1};
    const values = new Map([[storageKey(other),JSON.stringify(other)],[storageKey(undo),JSON.stringify({...undo,time:4})],
      [storageKey(check)+"-bad","invalid"],[storageKey(check),JSON.stringify({...check,time:2})]]);
    const store = {length:values.size,key:(i:number)=>Array.from(values.keys())[i],getItem:(k:string)=>values.get(k)} as Storage;
    const bad:string[]=[];
    expect(pendingChecks(store,check.actor,bad).map(c=>c.token)).toEqual([check.token,undo.token]);
    expect(bad).toEqual([storageKey(check)+"-bad"]);
    expect(values.size).toBe(4);
  });
  it("validates strict dates, distinct ids, quantities, actors, versions and actions",()=>{
    expect(validChange(check)).toBe(true);
    for(const patch of [{actor:""},{date:"2026-02-29"},{token:null},{stage:"receive"},{checked:1},
      {lines:[]},{lines:[...check.lines,...check.lines]},...[{qty:NaN},{qty:0},{version:"x"},{bonus:true}].map(l=>({lines:[{...check.lines[0],...l}]}))])
      expect(validChange({...check,...patch})).toBe(false);
  });
  it("monitors new order lines, edits and receiving without relying on array order",()=>{
    const base=sheetRevision([press,under],[]);
    expect(sheetRevision([under,press],[])).toBe(base);
    expect(sheetRevision([{...press,order_items:[{...line(1,9),field_version:id(88)}]},under],[])).not.toBe(base);
    expect(sheetRevision([press,under],[{id:id(12),status:"finalized"}])).not.toBe(base);
    expect(sheetRevision([press,under,{...under,id:id(12)}],[])).not.toBe(base);
  });
});

describe("physical kitchen handoff",()=>{
  it("checks harvest, pack and drop separately without signing on behalf of a receiver",()=>{
    const [group,other]=buildHandoffs([press,under],[]);
    expect(mayMark(group.lines[0],"pack")).toBe(false);
    const packed:Change={...undo,checked:true,stage:"pack"};
    const [next,remaining]=applyToParcels([group,other],[check,packed]);
    expect(mayMark(next.lines[0],"drop")).toBe(true);
    expect(next.lines[0]).toMatchObject({picked:true,packed:true,dropped:false,received:false});
    expect(remaining).toEqual(other);
    expect(next.signedBy).toBeNull();
    expect(mayMark({...next.lines[0],received:true},"drop")).toBe(false);
  });
  it("groups events once, carries extras and substitutions, and omits a full shortage",()=>{
    const bonus = {id:"50464558-abcd-8123-a456-789abcdef012",quantity:2,unit:"lbs",is_bonus:true,items:{name:"Extra tomato"}};
    const groups=buildHandoffs([press,{...press,id:id(44),event_name:"Dinner",order_items:[
      {...line(3,4),is_shorted:true,quantity_fulfilled:0},
      {...line(4,5),is_shorted:true,quantity_fulfilled:3,replacement_label:"Early Girl",replacement_quantity:2,replacement_unit:"lbs"},
    ]}],[{restaurant_id:id(8),status:"logged",delivery_items:[bonus,{...bonus,id:id(46),is_bonus:false}]}]);
    expect(groups).toHaveLength(1);
    const lines=groups[0].lines;
    expect(lines).toHaveLength(4);
    expect(lines.find(l=>l.id===id(3))?.omitted).toBe(true);
    expect(lines.find(l=>l.id===id(4))?.amount).toBe("3 lbs + 2 lbs Early Girl");
    expect(mayMark(lines.find(l=>l.id===bonus.id)!,"pack")).toBe(true);
  });
  it("never treats financial finalization as a named receiver sign-off",()=>{
    const delivery = {restaurant_id:id(8),status:"finalized",closed_by_name:"Casey"};
    expect(buildHandoffs([press],[delivery])[0]).toMatchObject({locked:true,signedBy:null});
    expect(buildHandoffs([press],[{...delivery,closed_at:"now"}])[0].signedBy).toBe("Casey");
  });
});
