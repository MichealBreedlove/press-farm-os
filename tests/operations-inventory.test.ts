import { describe, expect, it } from "vitest";
import { applyChange, inventorySummary, mergeStock, readStock, type Stock } from "../src/lib/operations/inventory";
import { demoInventory } from "./operations-inventory-fixture";

const data = demoInventory();
const item = data.stock[0];
const change = (s:Stock, amount:number, action="receive") =>
  applyChange(s,{id:s.id,revision:s.revision,amount,action},"Manager","2026-12-22T12:00:00Z");

describe("supply counts", () => {
  it("keeps both items after out-of-order saves and ignores stale responses", () => {
    const other = { ...item, id:"00000000-0000-4000-8000-000000000002", name:"Compost" };
    const first = change(item,2);
    const second = change(other,1,"use");
    const initial = { ...data, stock:[item,other], seedIssue:true };
    const combined = mergeStock(mergeStock(initial,second),first)!;
    expect(combined.stock).toEqual([first,second]);
    expect(combined.seeds).toBe(initial.seeds);
    expect(combined.seedIssue).toBe(true);
    expect(mergeStock(combined,item)).toBe(combined);
    expect(mergeStock(combined,first)).toBe(combined);
    expect(mergeStock(null,first)).toBeNull();
  });
  it("treats the reorder point as low, filters by location and keeps seed lots unplaced", () => {
    expect(inventorySummary(data,"all")).toEqual({total:2,low:1});
    expect(inventorySummary(data,"greenhouse")).toEqual({total:1,low:1});
    expect(inventorySummary(data,"unplaced")).toEqual({total:1,low:0});
    expect(inventorySummary(data,"farm")).toEqual({total:0,low:0});
    const empty = change(item,0,"count");
    const zero = applyChange(empty,{...empty,threshold:0,action:"edit"},"Admin",new Date().toISOString());
    expect(inventorySummary({stock:[zero], seeds:[]},"greenhouse").low).toBe(1);
  });
  it("records an immutable audit trail and preserves decimal quantities", () => {
    const received = change(item,0.3);
    const used = change(received,0.1,"use");
    expect(item.quantity).toBe(4);
    expect(used.quantity).toBe(4.2);
    expect(used.history[0]).toMatchObject({actor:"Manager",action:"use",previous:4.3,after:4.2});
    expect(readStock(item.id,JSON.stringify(used))).toEqual(used);
    expect(inventorySummary({...data,stock:[used]},"all").low).toBe(0);
  });
  it("rejects stale revisions, unauthorized keys, invalid values and negative balances", () => {
    for (const n of [-1,0,NaN,Infinity,0.0001,6]) expect(() => change(item,n,"use")).toThrow();
    for (const opts of [{revision:0},{id:"weekly_update_draft"},{action:"__proto__"},{amount:"2"},{action:"edit",site:"invalid"}]) {
      expect(() => applyChange(item,{...item,action:"use",amount:1,...opts},"M","now")).toThrow();
    }
    expect(() => readStock(item.id,"{}")).toThrow(/could not be read/);
    expect(() => applyChange(change(item,2),{...item,action:"receive",amount:2},"M","now")).toThrow(/Inventory changed/);
  });
  it("never takes calculated balances or manager identity from a client", () => {
    const updated = applyChange(item,{...item, action:"use",amount:1,quantity:100,actor:"Forged",history:[]},"Verified","2026-12-22T17:00:00Z");
    expect(updated.quantity).toBe(3);
    expect(updated.history.map(h=>h.actor)).toEqual(["Verified","Practice manager"]);
  });
});
