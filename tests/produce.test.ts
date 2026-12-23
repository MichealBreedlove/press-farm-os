import { beforeEach, describe, expect, it, vi } from "vitest";
import { afterChange, cropUnits, isStockChange, measured, parseQuantity, practice, referenceTotals,
  validBalance, type ProduceData, type StockChange } from "@/lib/produce";
import { POST } from "@/app/api/produce/route";

const fakes=vi.hoisted(() => ({
  auth:vi.fn(), admin:vi.fn(), rpc:vi.fn(), preview:vi.fn(),
}));
vi.mock("@/lib/supabase/server",() => ({ createClient:async () => ({}) }));
vi.mock("@/lib/supabase/admin",() => ({ createAdminClient:fakes.admin }));
vi.mock("@/lib/api-auth",() => ({ requireAdmin:fakes.auth }));
vi.mock("@/lib/operations/preview",() => ({ previewOnly:fakes.preview }));

const item_id="00000000-0000-4000-8000-000000000001";
const count:StockChange={
  id:"00000000-0000-4000-8000-000000000002",item_id,unit:"lbs",action:"count",quantity:0,revision:0,note:"",
};
const initial:ProduceData={
  since:"2026-12-17",today:"2026-12-23",
  crops:[{id:item_id,name:"Basil",unit_type:" bu, LBS ",yield_unit:"lbs",is_archived:false}],
  balances:[],movements:[],
  harvested:[{item_id,unit:"lbs",quantity:7}],delivered:[{item_id,unit:"lbs",quantity:3}],
};

describe("produce inventory",() => {
  it("does not infer on-hand from measured picks or deliveries, or double-add retries",() => {
    const stamp="2026-12-23T17:00:00Z";
    expect(cropUnits(initial.crops[0])).toEqual(["bu","lbs"]);
    expect(practice(initial,{...count,unit:"kg"},stamp)).toBe(initial);
    const first=practice(initial,count,stamp);
    expect(first.balances[0].amount).toBe(0);
    expect(first.movements[0].before_qty).toBeNull();
    const addition:StockChange={...count,id:"00000000-0000-4000-8000-000000000003",
      revision:1,action:"harvest",quantity:2.125};
    const next=practice(first,addition,stamp);
    expect(next.balances[0].amount).toBe(2.125);
    expect(practice(next,addition,stamp)).toBe(next);
    expect(practice(next,{...addition,id:"00000000-0000-4000-8000-000000000004"},stamp)).toBe(next);
    expect(initial.balances).toEqual([]);
    expect(validBalance({...next.balances[0],amount:NaN})).toBe(false);
    expect(validBalance({...next.balances[0],unit:""})).toBe(false);
  });

  it("requires precise units, quantities, valid revisions and reasons",() => {
    expect(parseQuantity(".125")).toBe(0.125);
    for (const input of ["", " ", "3.00001", "-2", "NaN", "2e3","1000001"]) expect(parseQuantity(input)).toBeNull();
    for (const invalid of [{quantity:null},{quantity:""},{quantity:NaN},{quantity:Infinity},{quantity:1.1234},
      {unit:""},{unit:"lbs,bu"},{revision:-1},{revision:1,note:" "},{action:"use",quantity:2},
      {action:"waste",quantity:2,revision:1},{action:"adjust"}]) expect(isStockChange({...count,...invalid})).toBe(false);
    expect(afterChange(0.3,"use",0.1)).toBe(0.2);
    expect(afterChange(2,"waste",2.001)).toBeNull();
    expect(afterChange(2,"count",0)).toBe(0);
    expect(afterChange(null,"harvest",2)).toBeNull();
    expect(afterChange(1000000,"harvest",0.001)).toBeNull();
  });

  it("separates units and drops unverifiable picks from reference totals",() => {
    const r={plantings:{item_id},source:"pick",field_estimate:false,quantity:2,unit:"bu"};
    const actual=measured([r,{...r,field_estimate:true},{...r,field_estimate:null},
      {...r,source:"manual",unit:"LBS",field_estimate:null}]);
    expect(referenceTotals([...actual,{item_id,unit:"lbs",quantity:0.125}]))
      .toEqual([{item_id,quantity:2,unit:"bu"},{item_id,quantity:2.125,unit:"lbs"}]);
    expect(referenceTotals([...actual,{item_id,unit:"",quantity:2}])).toBeNull();
    expect(measured([{...r,field_estimate:null,notes:"Measured at harvest."},
      {...r,field_estimate:true,notes:"Measured at harvest."}])).toEqual([{item_id,quantity:2,unit:"bu"}]);
  });
});

describe("manager produce endpoint",() => {
  const send=(body:unknown) => POST(new Request("https://pressfarm.io/api/produce",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
  }));
  beforeEach(() => {
    vi.resetAllMocks();
    fakes.auth.mockResolvedValue({ok:true,user:{id:"manager"}});
    fakes.preview.mockReturnValue(false);
    fakes.admin.mockReturnValue({
      from:() => ({select:() => ({single:async () => ({data:{id:"verified-farm"}})})}),
      rpc:fakes.rpc,
    });
  });

  it("blocks practice saves and non-managers before opening a privileged client",async () => {
    fakes.preview.mockReturnValue(true);
    expect((await send(count)).status).toBe(403);
    fakes.preview.mockReturnValue(false);
    fakes.auth.mockResolvedValue({ok:false,response:new Response(null,{status:403})});
    expect((await send(count)).status).toBe(403);
    expect(fakes.admin).not.toHaveBeenCalled();
  });

  it("ignores supplied actor and farm and makes stale changes explicit",async () => {
    expect((await send({...count,quantity:null})).status).toBe(400);
    expect(fakes.admin).not.toHaveBeenCalled();
    fakes.rpc.mockResolvedValueOnce({data:{replayed:true}});
    const response=await send({...count,actor_id:"other",farm_id:"other"});
    expect(await response.json()).toEqual({ok:true,replayed:true});
    expect(fakes.admin).toHaveBeenCalledWith("manager");
    expect(fakes.rpc).toHaveBeenCalledWith("record_produce_movement",{
      p_actor:"manager",p_farm:"verified-farm",p_token:count.id,p_item:item_id,p_action:"count",
      p_quantity:0,p_expected:0,p_unit:"lbs",p_note:"",
    });
    fakes.rpc.mockResolvedValueOnce({error:{message:"PRODUCE_CHANGED"}});
    expect((await send(count)).status).toBe(409);
  });
});
