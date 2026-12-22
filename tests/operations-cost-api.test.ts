import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/operations/costs/route";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { loadCosts } from "@/lib/operations/costs-server";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/utils", () => ({ todayPacific: () => "2026-12-21" }));
vi.mock("@/lib/operations/preview", () => ({ previewOnly:vi.fn() }));

const itemId = "00000000-0000-4000-8000-000000000001";
const allocation = { labor: 20, other: 10, area: 30 };
const version = "2026-12-10T15:00:01.123456+00:00";
function send(extra: object = {}) {
  return POST(new Request("https://example.test/api/admin/operations/costs", {
    method:"POST", headers:{"content-type":"application/json"},
    body: JSON.stringify({itemId, month:"2026-12", allocation, version:null, ...extra}),
  }));
}
function database(fail?: string) {
  const write = vi.fn();
  const where = vi.fn();
  const db = { from: (table: string) => {
    const q = {
      select: () => q, eq: (column:string, value:unknown) => { where(table,column,value); return q; },
      update: (obj:object) => { write("update", obj); return q; },
      insert: (obj:object) => { write("insert", obj); return q; },
      single: async () => ({data: fail === table ? null : {id: table === "farms" ? "farm" : "manager"}}),
      maybeSingle: async () => {
        if (table === "items") return {data:fail === table ? null : {id:itemId}};
        if (fail === "duplicate") return { error:{code:"23505"} };
        return {data:fail === "stale" ? null : {updated_at:version}};
      },
      order: () => q, gte: () => q, lte: () => q, like: () => q,
      range: async () => ({data:[],error:table === fail ? Error("private") : null}),
    };
    return q;
  }};
  vi.mocked(createAdminClient).mockReturnValue(db as unknown as ReturnType<typeof createAdminClient>);
  return {write,where};
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdmin).mockResolvedValue({ok:true,user:{id:"manager"}} as Awaited<ReturnType<typeof requireAdmin>>);
});

describe("crop cost access and persistence", () => {
  it("denies preview and non-admin writes before service access", async () => {
    vi.mocked(previewOnly).mockReturnValue(true);
    expect((await send()).status).toBe(403);
    vi.mocked(previewOnly).mockReturnValue(false);
    vi.mocked(requireAdmin).mockResolvedValue({ok:false,response:new Response(null,{status:401})} as Awaited<ReturnType<typeof requireAdmin>>);
    expect((await send()).status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("rejects remote months, unknown keys, negative costs and malformed versions", async () => {
    for (const override of [{month:"2027-01"}, {itemId:"other"}, {allocation:{...allocation,labor:-20}}, {version:"0"}])
      expect((await send(override)).status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("requires an active manager, single farm and matching item", async () => {
    for (const table of ["profiles","farms","items"]) {
      const {write} = database(table);
      expect((await send()).status).toBeGreaterThanOrEqual(400);
      expect(write).not.toHaveBeenCalled();
    }
  });
  it("groups by verified farm, crop and month and uses server actor and exact update version", async () => {
    const {write, where} = database();
    const key = "ops_cost_2026-12_" + itemId;
    const value = JSON.stringify({...allocation,updatedBy:"manager"});
    expect(await (await send({farmId:"other",updatedBy:"other"})).json()).toEqual({version});
    expect(write).toHaveBeenCalledWith("insert",{farm_id:"farm",key,value});
    expect((await send({version})).status).toBe(200);
    expect(write).toHaveBeenCalledWith("update",{value});
    expect(where).toHaveBeenCalledWith("farm_settings","updated_at",version);
    expect(where).toHaveBeenCalledWith("farm_settings","farm_id","farm");
    expect(where).toHaveBeenCalledWith("farm_settings","key",key);
  });
  it("returns a conflict on simultaneous inserts or stale updates", async () => {
    database("duplicate");
    expect((await send()).status).toBe(409);
    database("stale");
    expect((await send({version})).status).toBe(409);
  });
  it("fails closed when delivery records or saved allocations cannot load", async () => {
    for (const table of ["delivery_items","farm_settings","items"]) {
      database(table);
      await expect(loadCosts(createAdminClient(),"farm","2026-12-21")).rejects.toThrow("Could not load crop costs");
    }
  });
});
