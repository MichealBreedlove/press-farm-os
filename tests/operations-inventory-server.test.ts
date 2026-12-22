import { describe, expect, it, vi } from "vitest";
import { loadInventory, saveStock } from "@/lib/operations/inventory-server";
import { POST } from "@/app/api/admin/operations/inventory/route";
import { demoInventory } from "./operations-inventory-fixture";

const mocks = vi.hoisted(() => ({ admin:vi.fn(), auth:vi.fn(), preview:vi.fn() }));
vi.mock("@/lib/api-auth", () => ({requireAdmin:mocks.auth}));
vi.mock("@/lib/supabase/server", () => ({createClient:async () => ({})}));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient:mocks.admin}));
vi.mock("@/lib/operations/preview", () => ({previewOnly:mocks.preview}));
vi.mock("@/lib/constants", () => ({SEEDS_ENABLED:true}));

const [item] = demoInventory().stock;
const key = "ops_stock_v1_" + item.id;
const update = {id:item.id, revision:1, action:"use", amount:1};

function database(failSeed = false) {
  let saved = {value:JSON.stringify(item), updated_at:"v1"};
  const filters:Record<string,unknown>[] = [];
  const from = (table:string) => {
    const where:Record<string,unknown> = {};
    filters.push(where);
    let value = "";
    const q = {
      select:()=>q, like:()=>q, in:()=>q, order:()=>q,
      eq:(k:string,v:unknown) => {where[k]=v; return q;},
      update:(payload:{value:string}) => {value=payload.value;return q;},
      maybeSingle:async () => {
        if (!value) return {data:saved};
        if (saved.updated_at !== where.updated_at) return {data:null};
        saved = {value,updated_at:"v2"};
        return {data:{key}};
      },
      range:async () => table === "farm_settings" ? {data:[{key,value:saved.value}]} :
        failSeed ? {error:{message:"private db error"}} : {data:[{id:"S",variety:"Ararat",item:{name:"Basil"},
          on_hand:0,quantity_unit:"g",is_low:false,status:"active",packed_for_year:2026}]},
    };
    return q;
  };
  return {db:{from} as unknown as Parameters<typeof loadInventory>[0],filters};
}

describe("inventory server", () => {
  it("uses actual seed balances, handles zero and reports unavailable seed data separately", async () => {
    const {db,filters} = database();
    const result = await loadInventory(db,"F");
    expect(result.stock).toEqual([item]);
    expect(result.seeds[0]).toMatchObject({name:"Basil · Ararat · 2026",quantity:0,low:true});
    expect(filters.every(f=>f.farm_id==="F")).toBe(true);
    const incomplete = await loadInventory(database(true).db,"F");
    expect(incomplete.seedIssue).toBe(true);
    expect(incomplete.stock).toEqual([item]);
  });
  it("allows only one simultaneous update at the same revision", async () => {
    const {db,filters} = database();
    const outcomes = await Promise.allSettled([saveStock(db,"F","Alex",update),saveStock(db,"F","Taylor",update)]);
    expect(outcomes.filter(s=>s.status==="fulfilled")).toHaveLength(1);
    expect(outcomes.find(s=>s.status==="rejected")).toMatchObject({reason:{status:409}});
    expect(filters.filter(f=>f.updated_at==="v1")).toHaveLength(2);
    expect(filters.every(f=>f.farm_id==="F"&&f.key===key)).toBe(true);
    expect((await loadInventory(db,"F")).stock[0].quantity).toBe(3);
    await expect(saveStock(db,"F","Sam",update)).rejects.toMatchObject({status:409});
  });
  it("blocks non-managers and preview writes before service-role access", async () => {
    const req = new Request("https://example.org/api/admin/operations/inventory",{method:"POST"});
    mocks.auth.mockResolvedValueOnce({ok:false,response:new Response(null,{status:401})})
      .mockResolvedValueOnce({ok:true,user:{id:"admin"}});
    mocks.preview.mockReturnValue(true);
    expect((await POST(req)).status).toBe(401);
    expect((await POST(req)).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
});
