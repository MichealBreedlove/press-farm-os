import { describe, expect, it } from "vitest";
import { sampleSupplies } from "@/app/admin/supplies/samples";
import { applyChange, readStock } from "@/lib/operations/inventory";
import { reorderAmount, reorderCsv, reorderList } from "@/lib/operations/reorder";
import { loadReorderPlan } from "@/lib/operations/reorder-server";

const {today,inventory,plan} = sampleSupplies();
const [mix] = inventory.stock;
const at = "2026-12-29T20:00:00Z";
const update = { id:mix.id, revision:mix.revision };

describe("seed and supply order list",()=>{
  it("tracks a target separately from the threshold and preserves it through receipts",()=>{
    expect(reorderAmount({...mix,quantity:3})).toBe(5);
    expect(reorderAmount({...mix,quantity:3.001})).toBe(0);
    expect(reorderAmount({...mix,target:0.8,threshold:0.2,quantity:0.1})).toBe(0.7);
    const order = reorderList(inventory,plan);
    expect(order.supplies).toHaveLength(1);
    expect(order.supplies[0]).toMatchObject({amount:6,unit:"bags",context:"Greenhouse"});
    expect(order.seeds[0]).toMatchObject({amount:120,unit:"seeds"});
    const received = applyChange(mix,{...update,action:"receive",amount:6},"Manager",at);
    expect(received).toMatchObject({target:8,quantity:8,revision:2});
    expect(readStock(received.id,JSON.stringify(received))).toEqual(received);
    expect(reorderList({...inventory,stock:[received]},plan)).toEqual({supplies:[],seeds:order.seeds});
    expect(()=>applyChange(received,{...update,action:"receive",amount:6},"Manager",at)).toThrow(/changed/);
  });

  it("supports older stock records and explicitly clearing a target without changing the balance",()=>{
    const {target: _target, ...old} = mix;
    expect(reorderAmount(readStock(mix.id,JSON.stringify(old)))).toBeNull();
    expect(applyChange(mix,{...old,action:"edit"},"Manager",at).target).toBe(8);
    const cleared = applyChange(mix,{...mix,action:"edit",target:null},"Manager",at);
    expect(cleared.quantity).toBe(2);
    expect(reorderAmount(cleared)).toBeNull();
    for (const target of [3,2.9,-1,Infinity,10.0001,"9"]) {
      expect(()=>applyChange(mix,{...mix,action:"edit",target},"Manager",at)).toThrow();
    }
  });

  it("keeps locations and units separate and never buys for a low lot twice",()=>{
    const other = {...mix,id:"another",site:"farm" as const,unit:"lb",name:"=mix"};
    const list = reorderList({...inventory,stock:[other,mix]},plan);
    expect(list.supplies.map(r=>r.unit)).toEqual(["lb","bags"]);
    expect(list.seeds).toHaveLength(1);
    expect(reorderCsv(list)).toContain("'=mix");
    expect(reorderList({...inventory,seedIssue:true},plan).seeds).toEqual([]);
    expect(reorderList(inventory,[{...plan![0],toOrder:0}]).seeds).toEqual([]);
    expect(reorderList(inventory,[{...plan![0],onHandSeeds:null}]).seeds[0].amount).toBeNull();
  });
});

const lot = {id:"lot",itemId:"m",name:"Mustard",unit:"packet",status:"active",quantity:2,low:true};
const planting = {id:"p",seed_sowings:[],crop_name:"Mustard",item_id:"m",bed_feet:10,sow_date:"2027-01-05",status:"planned",
  location_quadrant:1,location_rows:"1"};
function database(options:{fail?:string;feet?:number|null;conversion?:number|null;logs?:{id:string}[]|null}={}) {
  const tables:Record<string,unknown[]> = {
    plantings:[{...planting,seed_sowings:options.logs===undefined?[]:options.logs,bed_feet:options.feet===undefined ? 10 : options.feet},
      {...planting,id:"backup",crop_name:"Mustard (backup if needed)"}],
    items:[{id:"m",name:"Mustard",seeds_per_row_ft:20,seeds_per_cell:null}],
    seeds:[{id:"lot",seeds_per_unit:options.conversion===undefined ? 40 : options.conversion}],
  };
  function from(table:string) {
    const q = {
      select:()=>q, gte:()=>q, lte:()=>q, order:()=>q,
      eq:(key:string,value:string)=>{if(key==="farm_id") expect(value).toBe("farm"); return q;},
      range:()=>Promise.resolve({data:tables[table],error:options.fail===table?"offline":null}),
      maybeSingle:()=>Promise.resolve({data:null,error:null}),
    };
    return q;
  }
  return {from} as unknown as Parameters<typeof loadReorderPlan>[0];
}

describe("seed order from the calendar",()=>{
  it("checks for a linked use before counting a planned row again",async()=>{
    const lines=await loadReorderPlan(database({logs:[{id:"a"},{id:"b"}]}),"farm",today,[lot]);
    expect(lines[0]).toMatchObject({seedsNeeded:0,toOrder:null,sowings:[{id:"p",reason:"seed use already logged"}]});
    await expect(loadReorderPlan(database({logs:null}),"farm",today,[lot])).rejects.toThrow(/linked sowings/);
  });
  it("uses known packet sizes only, and excludes backup plantings",async()=>{
    const lines = await loadReorderPlan(database(),"farm",today,[lot]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({seedsNeeded:200,onHandSeeds:80,toOrder:120,plantingIds:["p"]});
    const packets = await loadReorderPlan(database({conversion:null}),"farm",today,[lot]);
    expect(packets[0].toOrder).toBeNull();
  });
  it("withholds purchase quantities for unconfirmed field lengths, missing lots and partial reads",async()=>{
    const lines = await loadReorderPlan(database({feet:null}),"farm",today,[lot]);
    expect(lines[0].toOrder).toBeNull();
    expect(lines[0].uncounted[0].reason).toBe("no feet of row on the planting");
    await expect(loadReorderPlan(database(),"farm",today,[{...lot,quantity:null}])).rejects.toThrow();
    await expect(loadReorderPlan(database({fail:"seeds"}),"farm",today,[lot])).rejects.toThrow();
  });
});
