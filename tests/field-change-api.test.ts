import { beforeEach,describe,it,expect,vi } from "vitest";
import { POST } from "@/app/api/harvest/picked/route";
import { GET } from "@/app/api/harvest/revision/route";
import { middleware } from "@/middleware";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth:vi.fn(), admin:vi.fn(), rpc:vi.fn(), record:vi.fn(), preview:vi.fn(), session:vi.fn(),
}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:mocks.admin}));
vi.mock("@/lib/supabase/middleware",()=>({updateSession:mocks.session}));
vi.mock("@/lib/api-auth",()=>({requireRole:mocks.auth}));
vi.mock("@/lib/planting-calendar/server",()=>({recordPicks:mocks.record}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:mocks.preview}));
const actor="00000000-0000-4000-8000-000000000001";
const token="00000000-0000-4000-8000-000000000002";
const id="00000000-0000-4000-8000-000000000003";
const original={actor,token,date:"2026-12-22",stage:"pick",checked:true,lines:[{id,qty:5,version:null,bonus:false}]};
const send=(props={})=>POST(new Request("https://farm.test/api/harvest/picked",{method:"POST",body:JSON.stringify({...original,...props})}));
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.preview.mockReturnValue(false);
  mocks.auth.mockResolvedValue({ok:true,role:"harvester",user:{id:actor}});
  mocks.admin.mockReturnValue({rpc:mocks.rpc});
  mocks.rpc.mockResolvedValue({data:{updated:1,replayed:false}});
});

describe("field access and retries",()=>{
  it("rejects another account, invalid date and elevated action before privileged calls",async()=>{
    expect((await send({actor:id})).status).toBe(403);
    expect((await send({date:"2026-11-31"})).status).toBe(400);
    expect((await send({stage:"drop"})).status).toBe(403);
    mocks.auth.mockResolvedValue({ok:false,response:new Response("",{status:403})});
    expect((await GET(new Request("https://farm.test/api/harvest/revision?date=2026-12-22"))).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("blocks saves from previews at both boundaries",async()=>{
    mocks.preview.mockReturnValue(true);
    expect((await send()).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
    vi.stubEnv("VERCEL_ENV","preview");
    try {
      for(const path of ["orders/send-to-receiver","harvest/picked","orders/123/shortage","receiver/close-delivery","tasks/123/complete"]) {
        const res=await middleware(new NextRequest("https://farm.test/api/"+path,{method:"POST"}));
        expect(res.status).toBe(403);
      }
      expect(mocks.session).not.toHaveBeenCalled();
    } finally {vi.unstubAllEnvs();}
  });
  it("acknowledges the same token and only records a new estimate once",async()=>{
    expect(await (await send()).json()).toMatchObject({token,updated:1,replayed:false});
    expect(mocks.admin).toHaveBeenCalledWith(actor);
    expect(mocks.rpc).toHaveBeenCalledWith("apply_field_change",expect.objectContaining({p_actor:actor,p_lines:original.lines}));
    mocks.rpc.mockResolvedValue({data:{updated:1,replayed:true}});
    expect((await send()).status).toBe(200);
    expect(mocks.record).toHaveBeenCalledTimes(1);
  });
  it("does not re-delete yield after an undo and distinguishes uncertainty from a conflict",async()=>{
    expect((await send({checked:false})).status).toBe(200);
    mocks.rpc.mockResolvedValue({error:{message:"FIELD_CHANGED"}});
    expect((await send()).status).toBe(409);
    mocks.rpc.mockResolvedValue({data:{updated:0}});
    expect((await send()).status).toBe(503);
    expect(mocks.record).not.toHaveBeenCalled();
  });
});

it("only packs a separately added delivery item through the extra path",async()=>{
  mocks.auth.mockResolvedValue({ok:true,role:"admin",user:{id:actor}});
  const pack=(id:string)=>send({stage:"pack",lines:[{id,qty:1,version:null,bonus:true}]});
  expect((await pack(id)).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect((await pack("50464558-abcd-8123-a456-789abcdef012")).status).toBe(200);
});
