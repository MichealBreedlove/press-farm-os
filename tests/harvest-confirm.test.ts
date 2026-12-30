import { beforeEach,describe,expect,it,vi } from "vitest";
import { makeSupabaseMock } from "./helpers/supabase-mock";
import { PATCH } from "@/app/api/harvest/confirm/route";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";

vi.mock("@/lib/api-auth",()=>({requireAdmin:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:vi.fn()}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:vi.fn()}));

const id="00000000-0000-4000-8000-000000000011";
const plantingId="00000000-0000-4000-8000-000000000012";
const version="2026-12-17T18:00:00Z";
const body={id,plantingId,version,quantity:3.75};
const pick={id,planting_id:plantingId,order_item_id:"line",updated_at:version,source:"pick",farm_id:"farm",
  harvested_on:"2026-12-17",field_estimate:true,unit:"lg",quantity:2,notes:"Keep this note"};
function db(change:Record<string,unknown>={}) {
  const client=makeSupabaseMock({farms:[{id:"farm"}],planting_harvests:[
    {...pick,...change},{...pick,id:"another",order_item_id:"another-line"}],
    order_items:[{id:"line",quantity_requested:2}],produce_balances:[]});
  vi.mocked(createAdminClient).mockReturnValue(client as never);
  return client;
}
const submit=(values:Record<string,unknown>={},type="application/json")=>PATCH(new Request("https://example.test/api/harvest/confirm",{
  method:"PATCH",headers:{"content-type":type},body:JSON.stringify({...body,...values}),
}));
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(requireAdmin).mockResolvedValue({ok:true,user:{id:"manager"}} as never);
  vi.mocked(previewOnly).mockReturnValue(false);
});
describe("confirm a historical pick",()=>{
  it("uses the manager identity and changes only one harvest quantity",async()=>{
    const client=db();
    expect((await submit()).status).toBe(200);
    expect(createAdminClient).toHaveBeenCalledWith("manager");
    expect(client._data.planting_harvests[0]).toEqual({...pick,quantity:3.75});
    expect(client._data.planting_harvests[1].quantity).toBe(2);
    expect(client._calls.filter(c=>c.op==="update").map(c=>[c.table,c.payload])).toEqual([["planting_harvests",{quantity:3.75}]]);
  });
  it("accepts a measured amount equal to the estimate on an older pick",async()=>{
    const client=db({field_estimate:null,notes:null});
    expect((await submit({quantity:2})).status).toBe(200);
    expect(client._calls.some(c=>c.op==="update")).toBe(true);
  });
  it("refuses stale, corrected, future, cross-farm, unlinked, moved and non-pick rows",async()=>{
    for (const change of [{updated_at:"later"},{field_estimate:false},{harvested_on:"2999-12-17"},
      {farm_id:"other"},{order_item_id:null},{planting_id:"other"},{source:"manual"},
      {field_estimate:null,notes:"Measured at harvest."}]) {
      const client=db(change);
      expect((await submit()).status).toBe(409);
      expect(client._calls.some(c=>c.op==="update")).toBe(false);
    }
  });
  it("rejects new units, quantities outside limits, missing versions and invalid requests",async()=>{
    for (const patch of [{unit:"sm"},{quantity:0},{quantity:"2"},{quantity:1000001},{quantity:0.0001},{quantity:-1},
      {version:""},{id:""},{plantingId:null},{source:"manual"},{notes:"replace"}])
      expect((await submit(patch)).status).toBe(400);
    expect((await submit({},"text/plain")).status).toBe(415);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("denies preview saves and requests without manager access before reading records",async()=>{
    vi.mocked(previewOnly).mockReturnValue(true);
    expect((await submit()).status).toBe(403);
    vi.mocked(previewOnly).mockReturnValue(false);
    vi.mocked(requireAdmin).mockResolvedValue({ok:false,response:new Response(null,{status:401})} as never);
    expect((await submit()).status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
