import { describe, expect, it } from "vitest";
import { demoCanSend, demoHarvest, demoOrders, demoOrderCount, demoReceiving, demoToggle, emptyDemoState, DEMO_KITCHENS, DEMO_SHORT_ID, DEMO_BASE, DEMO_ADD_ON } from "@/lib/training-simulation";
import { harvestRestaurantPortion, isRowHarvested } from "@/lib/harvest";
import { receivingDifference, receivingProgress } from "@/lib/receiver-lines";
const rows = (s:ReturnType<typeof emptyDemoState>)=>demoHarvest(s).categories.flatMap(c=>c.rows);
describe("large four-department simulated delivery",()=>{
  it("represents 120 lines, four kitchens, five order records and one delivery day",()=>{
    const state=emptyDemoState(), h=demoHarvest(state);
    expect(demoOrders().length).toBe(5);
    expect(h.totalLines).toBe(120);
    expect(h.itemCount).toBe(30);
    expect(h.restaurantsInPlay.map(r=>r.name)).toEqual(DEMO_KITCHENS.map(k=>k.name));
    expect(demoOrderCount()).toBe(1);
    expect(rows(state).every(r=>Object.keys(r.qtyByRestaurant).length===4)).toBe(true);
    for (const r of rows(state)) expect(r.total).toBe(Object.values(r.qtyByRestaurant).reduce((a,b)=>a+b,0));
  });
  it("represents both chef contributions in the same merged PRESS line",()=>{
    const orders=demoOrders().filter(o=>o.restaurant.id==="demo-press");
    expect(orders).toHaveLength(1);
    expect(orders[0].order_items.find(i=>i.id===DEMO_SHORT_ID)?.quantity_requested).toBe(DEMO_BASE+DEMO_ADD_ON);
  });
  it("checks and undoes one kitchen portion without touching the other three",()=>{
    let state=emptyDemoState();
    const row=rows(state).find(r=>r.itemId==="demo-crop-0")!;
    const portion=harvestRestaurantPortion(row,"demo-press")!;
    state=demoToggle(state,portion,true);
    const changed=rows(state).find(r=>r.itemId===row.itemId)!;
    expect(changed.resolvedLineCount).toBe(1);
    expect(isRowHarvested(changed)).toBe(false);
    expect(isRowHarvested(harvestRestaurantPortion(changed,"demo-press")!)).toBe(true);
    expect(isRowHarvested(harvestRestaurantPortion(changed,"demo-understudy")!)).toBe(false);
    state=demoToggle(state,harvestRestaurantPortion(changed,"demo-press")!,false);
    expect(demoHarvest(state).resolvedLines).toBe(0);
  });
  it("blocks the simulated handoff until every portion is checked or shorted",()=>{
    let state={...emptyDemoState(),shortage:true,extra:true};
    expect(demoCanSend(state)).toBe(false);
    for(const r of rows(state)) state=demoToggle(state,r,true);
    expect(demoCanSend(state)).toBe(true);
    expect(demoHarvest(state).resolvedLines).toBe(120);
    expect(state.picked[DEMO_SHORT_ID]).toBeUndefined();
    const row=rows(state).find(r=>r.itemId==="demo-crop-0")!;
    expect(row.qtyByRestaurant["demo-press"]).toBe(7);
  });
  it("retains 2 lbs short for PRESS and 3 extra bunches for PRESS Bar without double-counting",()=>{
    let state={...emptyDemoState(),shortage:true,extra:true};
    for(const r of rows(state)) state=demoToggle(state,r,true);
    const press=demoReceiving(state,"demo-press").lines;
    const bar=demoReceiving(state,"demo-bar").lines;
    const short=press.find(l=>l.dbId===DEMO_SHORT_ID)!;
    expect(short).toMatchObject({ordered:9,delivered:7,status:"short"});
    expect(receivingDifference(short)).toBe(-2);
    const mint=bar.filter(l=>l.item.name==="Mint");
    expect(mint).toHaveLength(2);
    const extra=mint.find(l=>l.kind==="delivery_item")!;
    expect(receivingDifference(extra)).toBe(3);
    expect(extra.status).toBe("extra");
    expect(mint.reduce((sum,line)=>sum+receivingDifference(line),0)).toBe(3);
    const checked=demoReceiving(state,"demo-bar",{[extra.dbId]:true}).lines;
    expect(checked.filter(l=>l.receivedAt).map(l=>l.dbId)).toEqual([extra.dbId]);
    expect(demoReceiving(state,"demo-understudy").lines.every(l=>receivingDifference(l)===0)).toBe(true);
    expect(demoReceiving(state,"demo-events").lines).toHaveLength(30);
  });
  it("verifies every kitchen separately, keeps duplicate event submissions, and resets cleanly",()=>{
    let state=emptyDemoState();
    for(const r of rows(state)) state=demoToggle(state,r,true);
    const press=demoReceiving(state,"demo-press").lines;
    const check=Object.fromEntries(press.map(l=>[l.dbId,true]));
    expect(receivingProgress(demoReceiving(state,"demo-press",check).lines)).toMatchObject({total:30,remaining:0,percent:100});
    expect(receivingProgress(demoReceiving(state,"demo-events",check).lines)).toMatchObject({total:30,remaining:30});
    expect(demoHarvest(emptyDemoState()).resolvedLines).toBe(0);
  });
});
