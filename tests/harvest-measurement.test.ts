import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseMock } from "./helpers/supabase-mock";
import { GET, PATCH } from "@/app/api/harvest/measurement/route";
import { PATCH as correctHarvest } from "@/app/api/plantings/[id]/harvests/[harvestId]/route";
import { requireAdmin, requireRole } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { recordPicks } from "@/lib/planting-calendar/server";
import { ADJUSTED_MEASUREMENT, MEASURED_PICK, isMeasuredPick } from "@/lib/yield-capture/measurement";

vi.mock("@/lib/api-auth", () => ({ requireRole: vi.fn(), requireAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/operations/preview", () => ({ previewOnly: vi.fn() }));

const id = "279b42b0-a8da-4ecd-b2bd-8c828f837b80";
const date = "2027-01-06";
const url = "https://example.test/api/harvest/measurement?line=" + id + "&date=" + date;
const request = (body: Record<string, unknown>) =>
  new Request(url, { method:"PATCH", body:JSON.stringify(body) });
const measurement = { id:"pick1", quantity:4.5, plantingId:"second", version:"old|picked|order" };
const calendar = { params:Promise.resolve({id:"first", harvestId:"pick1"}) };

function fixture() {
  const planting = { farm_id:"farm", item_id:"lettuce", status:"harvesting", crop_name:"Gem lettuce",
    sow_date:"2026-11-23", harvest_start:"2026-12-26", harvest_end:"2027-01-12" };
  const sb = makeSupabaseMock({
    plantings: [
      { ...planting, id:"first", location_rows:"1" }, { ...planting, id:"second", location_rows:"2" },
      { ...planting, id:"other", farm_id:"elsewhere" }, { ...planting, id:"herb", item_id:"dill" },
      { ...planting, id:"planned", status:"planned" }, { ...planting, id:"early", harvest_start:"2027-01-10" },
    ],
    order_items:[{ id, updated_at:"order", picked_at:"picked", is_shorted:false, quantity_requested:5,
      orders:{ status:"submitted", delivery_date:date, event_date:null, restaurant_id:"r1", restaurants:{ farm_id:"farm", slug:"press" } },
      availability_items:{item_id:"lettuce", restaurant_id:"r1"} }],
    event_requests:[{order_item_id:"other-line",status:"accepted"},{order_item_id:id,status:"pending"}],
    planting_harvests:[
      { id:"pick1", order_item_id:id, farm_id:"farm", planting_id:"first", source:"pick", quantity:5,
        unit:"lbs", harvested_on:date, notes:null, created_at:"old", updated_at:"old" },
      { id:"pick2", order_item_id:"other-line", farm_id:"farm", planting_id:"first", source:"pick", quantity:3 },
    ],
  });
  vi.mocked(createAdminClient).mockReturnValue(sb as never);
  return sb;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireRole).mockResolvedValue({ ok:true, role:"harvester", user:{ id:"crew" } } as never);
  vi.mocked(requireAdmin).mockResolvedValue({ ok:true, user:{ id:"manager" } } as never);
  vi.mocked(previewOnly).mockReturnValue(false);
});

describe("optional harvest measurements", () => {
  it("keeps valid small measurements and prevents precision loss in storage totals",async()=>{
    const client=fixture();
    expect((await correctHarvest(request({quantity:0.0001}),calendar)).status).toBe(400);
    expect(client._data.planting_harvests[0].quantity).toBe(5);
    expect((await correctHarvest(request({quantity:0.001}),calendar)).status).toBe(200);
    expect(client._data.planting_harvests[0].quantity).toBe(0.001);
  });
  it("refuses a stale calendar amount after another manager has edited the harvest",async()=>{
    const client=fixture();
    expect((await correctHarvest(request({quantity:6,version:"stale"}),calendar)).status).toBe(409);
    expect(client._data.planting_harvests[0].quantity).toBe(5);
    expect((await correctHarvest(request({quantity:6,version:"old"}),calendar)).status).toBe(200);
  });
  it("shows only eligible locations for this farm and crop, with a clear preview flag", async () => {
    fixture();
    vi.mocked(previewOnly).mockReturnValue(true);
    const res = await GET(new Request(url));
    const data = await res.json();
    expect(data).toMatchObject({ id:"pick1", quantity:5, requested:5, measured:false, preview:true, event:false });
    expect(data.sources.map((p:{id:string}) => p.id)).toEqual(["first","second"]);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect((await PATCH(request(measurement))).status).toBe(403);
    expect(createAdminClient).toHaveBeenCalledTimes(1);
  });

  it.each(["section", "date", "kitchen", "accepted request"])("identifies an events portion by %s", async signal => {
    const sb = fixture();
    const line = sb._data.order_items[0];
    if (signal === "section") line.menu_section = "events";
    if (signal === "date") line.orders.event_date = date;
    if (signal === "kitchen") line.orders.restaurants.slug = "events";
    if (signal === "accepted request") sb._data.event_requests[1].status = "accepted";
    expect(await (await GET(new Request(url))).json()).toMatchObject({event:true});
    expect(sb._calls).toHaveLength(0);
  });

  it("updates just one pick and preserves that measurement on a repeated check and undo", async () => {
    const sb = fixture();
    const res = await PATCH(request({ ...measurement, unit:"kg", farm_id:"other", quantity_requested:7 }));
    expect(res.status).toBe(200);
    await recordPicks(sb as never, [id], true, "crew");
    expect(sb._data.planting_harvests).toHaveLength(2);
    expect(sb._data.planting_harvests[0]).toMatchObject({
      id:"pick1", quantity:4.5, planting_id:"second", source:"pick", notes:MEASURED_PICK, unit:"lbs", farm_id:"farm",
    });
    expect(isMeasuredPick(sb._data.planting_harvests[0])).toBe(true);
    expect(sb._data.order_items[0]).toMatchObject({ quantity_requested:5, picked_at:"picked", is_shorted:false });
    expect(sb._calls.map(c => c.table)).toEqual(["planting_harvests"]);
    const read = await (await GET(new Request(url))).json();
    expect(read).toMatchObject({ measured:true, quantity:4.5, plantingId:"second" });
    await recordPicks(sb as never,[id],false,"crew");
    expect(sb._data.planting_harvests.map(p=>p.id)).toEqual(["pick1", "pick2"]);
    expect(sb._data.planting_harvests[0]).toMatchObject({ quantity:4.5, notes:MEASURED_PICK });
  });

  it("rejects inactive or unrelated roles before making privileged reads", async () => {
    vi.mocked(requireRole).mockResolvedValue({ok:false,response:new Response("",{status:403})} as never);
    expect((await GET(new Request(url))).status).toBe(403);
    expect((await PATCH(request(measurement))).status).toBe(403);
    expect(requireRole).toHaveBeenCalledWith({},["admin","harvester"],{requireActive:true});
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("protects a manager's correction even with no note and a current version", async () => {
    const sb = fixture();
    expect((await correctHarvest(request({quantity:8}), calendar)).status).toBe(200);
    const pick = sb._data.planting_harvests[0];
    pick.updated_at = "new"; // Mimic migration 117's trigger.
    expect(pick).toMatchObject({quantity:8, notes:null});
    expect(await (await GET(new Request(url))).json()).toEqual({error:"managed"});
    const res = await PATCH(request({...measurement, version:"new|picked|order"}));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({error:"managed"});
    expect(sb._calls).toHaveLength(1);
  });

  it.each([{}, {notes:MEASURED_PICK}])("locks a measured pick after a calendar edit with %j", async changes => {
    const sb = fixture();
    const pick = sb._data.planting_harvests[0];
    pick.notes = MEASURED_PICK;
    const res = await correctHarvest(request({quantity:6, ...changes}), calendar);
    expect(res.status).toBe(200);
    expect(pick).toMatchObject({quantity:6, notes:ADJUSTED_MEASUREMENT});
    expect(isMeasuredPick(pick)).toBe(true);
    expect((await PATCH(request(measurement))).status).toBe(409);
    expect(sb._calls).toHaveLength(1);
  });

  it("keeps manager notes on a partial edit and allows them to be cleared", async () => {
    const sb = fixture();
    const pick = sb._data.planting_harvests[0];
    pick.notes = "Counted twice";
    await correctHarvest(request({quantity:7}), calendar);
    expect(pick).toMatchObject({quantity:7, notes:"Counted twice"});
    await correctHarvest(request({notes:""}), calendar);
    expect(pick.notes).toBeNull();
  });

  it("never recreates an undone pick, overwrites a correction or substitutes another planting", async () => {
    const sb = fixture();
    for (const patch of [{ version:"stale" }, { id:"pick2" }, { plantingId:"herb" }, { plantingId:"planned" }, { plantingId:"other" }]) {
      expect((await PATCH(request({ ...measurement, ...patch }))).status).toBe(409);
    }
    sb._data.planting_harvests[0].notes = "Supervisor correction";
    expect((await PATCH(request(measurement))).status).toBe(409);
    sb._data.planting_harvests = [];
    expect((await PATCH(request(measurement))).status).toBe(409);
    expect(sb._calls).toHaveLength(0);
  });

  it("refuses unpicked, shorted, wrong-date, and completed portions", async () => {
    for (const field of ["unpicked","shorted","otherDate","complete"]) {
      const sb = fixture();
      const row = sb._data.order_items[0];
      if (field === "unpicked") row.picked_at = null;
      if (field === "shorted") row.is_shorted = true;
      if (field === "otherDate") row.orders.delivery_date = "2027-01-07";
      if (field === "complete") row.orders.status = "fulfilled";
      expect((await PATCH(request(measurement))).status).toBe(409);
      expect(sb._calls).toHaveLength(0);
    }
  });

  it("validates dates, identifiers and positive quantities before querying", async () => {
    for (const quantity of [null,"2",0,-5,1000001,1.0001]) expect((await PATCH(request({...measurement,quantity}))).status).toBe(400);
    expect((await GET(new Request(url.replace(date,"2027-02-29")))).status).toBe(400);
    expect((await GET(new Request(url.replace(id,"invalid")))).status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
