import { expect, it, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { POST } from "@/app/api/seeds/[seedId]/sowings/route";
import { PATCH } from "@/app/api/plantings/[id]/route";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

function fixture() {
  const db=makeSupabaseMock({
    profiles:[{id:"test-admin",role:"admin"}],farms:[{id:"farm-1"}],
    plantings:[{id:"p",farm_id:"farm-1",crop_name:"Basil",status:"planned",sow_date:"2026-12-23"}],
    seeds:[{id:"lot",farm_id:"farm-1"}],seed_sowings:[],
  });
  vi.mocked(createAdminClient).mockReturnValue(db as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(createClient).mockResolvedValue(db as unknown as Awaited<ReturnType<typeof createClient>>);
  return db._data;
}
const manual=(amount_used:unknown)=>POST(new Request("http://test/api/seeds/lot/sowings",{
  method:"POST",body:JSON.stringify({amount_used})}),{params:Promise.resolve({seedId:"lot"})});

it.each([0,-1,0.004,100000000,"0.003","4g",true,null])("rejects unusable amounts before writing any changes (%s)",async seed_used=>{
  const data=fixture();
  const res=await PATCH(new Request("http://test/api/plantings/p",{method:"PATCH",
    body:JSON.stringify({status:"planted",seed_used})}),{params:Promise.resolve({id:"p"})});
  expect(res.status).toBe(400);
  expect((await manual(seed_used)).status).toBe(400);
  expect(data.plantings[0].status).toBe("planned");
  expect(data.seed_sowings).toHaveLength(0);
});

it("saves a manual use at the precision of the lot ledger",async()=>{
  const data=fixture();
  expect((await manual("1.005")).status).toBe(201);
  expect(data.seed_sowings).toMatchObject([{amount_used:1.01,seed_id:"lot"}]);
});
