import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(()=>({ role:vi.fn(), lookup:vi.fn(), deliveries:vi.fn(), update:vi.fn(), lock:vi.fn() }));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({})}));
vi.mock("@/lib/api-auth",()=>({requireRole:m.role}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:(table:string)=>{
  if(table==="deliveries")return {select:()=>({eq:()=>({eq:m.deliveries})})};
  return {select:()=>({eq:()=>({maybeSingle:m.lookup})}),update:(patch:unknown)=>({eq:()=>({select:()=>m.update(patch)})})};
}})}));
vi.mock("@/lib/delivery-write",()=>({
  busyMessage:"busy",lockedMessage:"locked",
  deliveryLocked:(r:{status?:string;closed_at?:string|null})=>r.status==="finalized"||r.status==="closed"||!!r.closed_at,
  withDeliveryWrite:m.lock,
}));
import { POST } from "@/app/api/receiver/check-line/route";
import { todayPacific, addDaysISO } from "@/lib/utils";
const req=(body:unknown)=>new Request("https://test.invalid/api/receiver/check-line",{method:"POST",body:JSON.stringify(body)});
const body={kind:"order_item",id:"fixture",received:true};
const parent=()=>({delivery_date:todayPacific(),restaurant_id:"fixture-press"});
beforeEach(()=>{
  vi.resetAllMocks();
  m.role.mockResolvedValue({ok:true,role:"receiver",user:{id:"fixture"}});
  m.lookup.mockResolvedValue({data:{order:parent()},error:null});
  m.deliveries.mockResolvedValue({data:[{status:"pending",closed_at:null}],error:null});
  m.update.mockResolvedValue({data:[{id:"fixture"}],error:null});
  m.lock.mockImplementation(async (_a,_d,fn)=>fn());
});
describe("receiver write safeguards",()=>{
  it("rejects invalid booleans and null before accessing the database",async()=>{
    expect((await POST(req({...body,received:"false"}))).status).toBe(400);
    expect((await POST(req(null))).status).toBe(400);
    expect(m.lookup).not.toHaveBeenCalled();
  });
  it("rejects an unauthorized role before performing any writes",async()=>{
    m.role.mockResolvedValue({ok:false,response:new Response(null,{status:403})});
    expect((await POST(req(body))).status).toBe(403);
    expect(m.role).toHaveBeenCalledWith(expect.anything(),["receiver","admin"]);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("checks an open order line and supports explicit undo",async()=>{
    expect((await POST(req(body))).status).toBe(200);
    expect(m.update).toHaveBeenCalledWith({received_at:expect.any(String)});
    expect((await POST(req({...body,received:false}))).status).toBe(200);
    expect(m.update).toHaveBeenLastCalledWith({received_at:null});
  });
  it("locks signed-off ordered lines even for admin",async()=>{
    m.role.mockResolvedValue({ok:true,role:"admin"});
    m.deliveries.mockResolvedValue({data:[{status:"finalized",closed_at:"signed"}],error:null});
    expect((await POST(req(body))).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("rechecks an extra after acquiring the lock; concurrent close cannot be overwritten",async()=>{
    m.lookup.mockResolvedValueOnce({data:{delivery:{...parent(),status:"pending"}},error:null})
      .mockResolvedValueOnce({data:{delivery:{...parent(),status:"finalized"}},error:null});
    expect((await POST(req({...body,kind:"delivery_item"}))).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("rejects historical receiver writes and unavailable locks",async()=>{
    m.lookup.mockResolvedValueOnce({data:{order:{...parent(),delivery_date:addDaysISO(todayPacific(),-8)}},error:null});
    expect((await POST(req(body))).status).toBe(403);
    m.lock.mockResolvedValueOnce(null);
    expect((await POST(req(body))).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });
  it("does not report success for failed or missing writes",async()=>{
    m.update.mockResolvedValueOnce({error:{message:"fixture failure"}});
    expect((await POST(req(body))).status).toBe(500);
    m.update.mockResolvedValueOnce({data:[],error:null});
    expect((await POST(req(body))).status).toBe(409);
  });
});
