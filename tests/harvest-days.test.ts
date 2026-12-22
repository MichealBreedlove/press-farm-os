import { describe, expect, it } from "vitest";
import { harvestDays, harvestTab, harvestTabUrl, type OpenDay } from "@/lib/harvest-days";
import { loadHarvestDays } from "@/lib/harvest-days-server";

const today = "2026-12-21";
const event = "2026-12-31";
const nextYear = "2027-01-02";
const order = (delivery_date: string, status = "submitted") => ({ delivery_date, status });

describe("Farm hand delivery calendar", () => {
  it("adds later orders without moving staff off today's empty sheet", () => {
    const plan = harvestDays(today,[today,"2026-12-24"],[order(event)],undefined);
    expect(plan.date).toBe(today);
    expect(plan.dates).toEqual([today,"2026-12-24",event]);
    expect(plan.orderDates).toEqual([event]);
  });

  it("marks a delivery date once across multiple kitchens, requests and order states", () => {
    const plan = harvestDays(today,[event,today,event],[
      order(nextYear,"in_progress"), order(event), order(event), order(event,"in_progress"),
      order("2026-12-27","draft"), order("2026-12-28","cancelled"), order(today,"fulfilled"),
    ],event);
    expect(plan.dates).toEqual([today,event,nextYear]);
    expect(plan.orderDates).toEqual([event,nextYear]);
    expect(plan.date).toBe(event);
  });

  it("keeps the existing fallback and preserves direct links to historical or unscheduled days", () => {
    const yesterday = "2026-12-20";
    expect(harvestDays(today,[yesterday],[],undefined).date).toBe(yesterday);
    expect(harvestDays(today,[event,today],[],yesterday).dates).toEqual([yesterday,today,event]);
    expect(harvestDays(today,[],[],nextYear).date).toBe(nextYear);
    expect(harvestDays(today,[],[],undefined).date).toBe(today);
  });

  it("rejects ambiguous or impossible links before offering a checklist", () => {
    for (const date of ["","2026-02-29","2026-11-31","0000-01-01","2026-13-02",[today,event]]) {
      const result = harvestDays(today,[today],[order(event)],date);
      expect(result.invalidDate).toBe(true);
      expect(result.dates).toEqual([today,event]);
    }
    expect(harvestDays(today,[],[],"2028-02-29").invalidDate).toBe(false);
    expect(harvestTabUrl("https://pressfarm.io/harvest?date=bad","tasks",null).searchParams.get("date")).toBe("bad");
  });

  it("keeps Tasks first and recognizes links to either tab", () => {
    expect(harvestTab(undefined,undefined)).toBe("tasks");
    expect(harvestTab("harvest",null)).toBe("harvest");
    expect(harvestTab("tasks",event)).toBe("tasks");
    expect(harvestTab(undefined,event)).toBe("harvest");
  });

  it("keeps the same delivery through Tasks, reload, and return to Harvest", () => {
    const tasks = harvestTabUrl("https://pressfarm.io/harvest?tab=harvest&date="+event+"&source=test","tasks",event);
    expect(tasks.searchParams.get("date")).toBe(event);
    expect(harvestTab(tasks.searchParams.get("tab"),tasks.searchParams.get("date"))).toBe("tasks");
    const restored = harvestDays(today,[today],[order(event)],tasks.searchParams.get("date"));
    const back = harvestTabUrl(tasks.href,"harvest",restored.date);
    expect(back.searchParams.get("tab")).toBe("harvest");
    expect(back.searchParams.get("date")).toBe(event);
    expect(back.searchParams.get("source")).toBe("test");
    expect(harvestTabUrl("https://pressfarm.io/harvest","harvest",today).searchParams.get("date")).toBe(today);
  });
});

function fixture(rows: OpenDay[], failedPage = -1, failedSchedule = false) {
  const calls: unknown[][] = [];
  const db = {
    from(table: string) {
      const builder = {
        select(cols: string) { calls.push([table,"select",cols]); return this; },
        in(key: string, values: string[]) { calls.push([table,"in",key,values]); return this; },
        gte(key: string, value: string) { calls.push([table,"gte",key,value]); return this; },
        lte(key: string, value: string) { calls.push([table,"lte",key,value]); return this; },
        order(key: string) {
          calls.push([table,"order",key]);
          return table === "delivery_dates" ? (failedSchedule
            ? {data:null,error:"unavailable"} : {data:[{date:today}],error:null}) : this;
        },
        range(from: number,to: number) {
          calls.push([table,"range",from,to]);
          return Promise.resolve(from === failedPage ? {data:null,error:"unavailable"} :
            {data:rows.slice(from,to+1),error:null});
        },
      };
      return builder;
    },
  };
  return { db: db as unknown as Parameters<typeof loadHarvestDays>[0], calls };
}

describe("Harvest schedule reads", () => {
  it("pages open dates past 1,000 rows and uses one Pacific day for both bounds", async () => {
    const { db, calls } = fixture([...Array(1000).fill(order(today)),order(event)]);
    const days = await loadHarvestDays(db,today,undefined);
    expect(days.orderDates).toEqual([today,event]);
    expect(days.datesUnavailable).toBe(false);
    expect(calls).toContainEqual(["orders","range",1000,1999]);
    expect(calls).toContainEqual(["orders","select","delivery_date,status"]);
    expect(calls).toContainEqual(["orders","in","status",["submitted","in_progress"]]);
    expect(calls).toContainEqual(["orders","gte","delivery_date","2026-12-19"]);
    expect(calls).toContainEqual(["delivery_dates","lte","date","2026-12-29"]);
    expect(calls.some(c => c[0] === "orders" && c[1] === "lte")).toBe(false);
  });

  it("does not trust partial order results, but keeps the selected sheet reachable", async () => {
    const { db } = fixture(Array(1000).fill(order(today)),1000);
    const days = await loadHarvestDays(db,today,event);
    expect(days.datesUnavailable).toBe(true);
    expect(days.orderDates).toEqual([]);
    expect(days.date).toBe(event);
  });

  it("shows verified bookings if the regular schedule fails", async () => {
    const { db } = fixture([order(event)],-1,true);
    const days = await loadHarvestDays(db,today,undefined);
    expect(days.datesUnavailable).toBe(true);
    expect(days.dates).toEqual([today,event]);
    expect(days.orderDates).toEqual([event]);
  });
});
