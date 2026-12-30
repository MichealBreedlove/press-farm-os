import { describe,expect,it } from "vitest";
import { checkSeedLots, confirmDeliveryNotes, needsDeliveryCheck } from "@/lib/operations/seed-checks";
import { lowSeedLot } from "@/lib/seed-lots";
import { inventorySummary,type SeedLot } from "@/lib/operations/inventory";
import { reorderList,reorderCsv } from "@/lib/operations/reorder";
import { seedOrderCsv,type SeedOrderLine } from "@/lib/planting-calendar/seed-order";

const entry:SeedOrderLine={key:"entry",itemId:"a",crop:"Lettuce",variety:"Ruby Wave (red)",
  earliestSow:"2027-01-20",plantingIds:["1"],seedsNeeded:70,toOrder:70,otherVarieties:1,
  uncounted:[],onHandSeeds:0,onHand:[]};
const lot:SeedLot={id:"lot",itemId:"a",name:"Lettuce · Ruby Wave",variety:"Ruby Wave",quantity:10,unit:"g",low:true};
describe("seed review",()=>{
  it("distinguishes a depleted lot from an active lot near the threshold",()=>{
    expect(inventorySummary({stock:[],seeds:[lot,{...lot,id:"gone",status:"exhausted",quantity:0}]},"all"))
      .toEqual({total:2,low:1});
  });
  it("requires a positive receipt record, keeps the original note and never appends twice",()=>{
    const note="Recorded in stock before delivery. Box still in transit.";
    expect(needsDeliveryCheck(note+"\nDelivery confirmed?")).toBe(true);
    expect(needsDeliveryCheck(note+"\nNo delivery confirmed.")).toBe(true);
    const result=confirmDeliveryNotes(note);
    expect(result).toBe(note+"\nDelivery confirmed");
    expect(confirmDeliveryNotes(result)).toBe(result);
    expect(needsDeliveryCheck(result)).toBe(false);
    expect(needsDeliveryCheck(result+"\n"+note)).toBe(true);
    expect(needsDeliveryCheck("Weighed 4 g")).toBe(false);
    expect(needsDeliveryCheck(null)).toBe(false);
  });
  it("shows possible label matches without allocating stock or making purchase recommendations",()=>{
    for(const variety of ["Ruby Wave (red)","Mix, mostly Ruby Wave & Sand", "Ruby Wave"]) {
      const cross=variety==="Ruby Wave";
      const result=checkSeedLots({...entry,variety},[{...lot,itemId:cross?"b":"a"}]);
      expect(result.lotChecks?.[0].reason).toMatch(cross?/another crop/:/Compare variety/);
      expect(result.toOrder).toBeNull();
      expect(result.onHand).toEqual([]);
      expect(seedOrderCsv([result])).toContain("compare by hand");
      const list=reorderList({stock:[],seeds:[lot]},[result]);
      expect(list.seeds[0].amount).toBeNull();
      expect(reorderCsv(list)).toContain("10 g recorded");
    }
    expect(entry.toOrder).toBe(70);
    expect(lot.quantity).toBe(10);
  });
  it("requires a delivery check even when a planned count appears covered",()=>{
    const covered={...entry,variety:"Ruby Wave",toOrder:0,onHandSeeds:105};
    expect(checkSeedLots(covered,[lot])).toBe(covered);
    expect(checkSeedLots(covered,[{...lot,checkDelivery:true}])).toMatchObject({
      toOrder:null,onHandSeeds:null,lotChecks:[{reason:"Check delivery"}],
    });
  });
  it("reviews a similar lot if the exact match covers only some of the plan",()=>{
    const short={...entry,onHandSeeds:10,toOrder:60};
    const exact={...lot,id:"exact",variety:"Ruby   Wave (red)",unit:"seeds"};
    expect(checkSeedLots(short,[exact])).toBe(short);
    expect(checkSeedLots(short,[exact,lot])).toMatchObject({
      toOrder:null,lotChecks:[{id:lot.id,reason:"Compare variety labels"}],
    });
    const covered={...entry,toOrder:0,onHandSeeds:80};
    expect(checkSeedLots(covered,[{...exact,quantity:80},lot])).toBe(covered);
  });
  it("uses consistent low stock filters for the seed catalog and supply counts",()=>{
    const regular={status:"active",is_low:false,on_hand:5};
    expect(lowSeedLot(regular)).toBe(false);
    expect(lowSeedLot({...regular,on_hand:null})).toBe(false);
    expect(lowSeedLot({...regular,status:"low"})).toBe(true);
    expect(lowSeedLot({...regular,on_hand:0})).toBe(true);
    expect(lowSeedLot({...regular,is_low:true})).toBe(true);
    for (const status of ["discarded","exhausted"]) {
      expect(lowSeedLot({status,is_low:true,on_hand:0})).toBe(false);
    }
  });
  it("rejects fragments, unused lots and unrelated varieties",()=>{
    for (const seed of [{...lot,quantity:0},{...lot,status:"exhausted"},{...lot,status:"discarded"},
      {...lot,variety:"Rub"},{...lot,itemId:"c",variety:"Ruby Wave Orange"},{...lot,variety:undefined}]) {
      expect(checkSeedLots(entry,[seed])).toBe(entry);
    }
  });
});
