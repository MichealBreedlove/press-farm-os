import {beforeEach,describe,expect,it,vi} from "vitest";
import {availability,balanceCrew,reviewAssignment,staffWork,type StaffJob} from "@/lib/farm-plan/staffing";
import {defaults} from "@/lib/farm-plan/capacity";
import {POST} from "@/app/api/admin/operations/balance/route";

const fake=vi.hoisted(()=>({auth:vi.fn(),db:vi.fn(),preview:vi.fn(),load:vi.fn()}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:fake.auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:fake.db}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:fake.preview}));
vi.mock("@/lib/farm-plan/server",()=>({loadCrewWork:fake.load}));
vi.mock("@/lib/utils",async o=>({...await o<typeof import("@/lib/utils")>(),todayPacific:()=>"2026-12-21"}));

const today="2026-12-21";
const people=[{id:"a",name:"Avery",owner:true},{id:"b",name:"Sam",owner:false}];
const task:StaffJob={id:"task",title:"Check equipment",status:"open",source:"manual",type:"maintenance",
  due_date:today,starts_on:today,updated_at:"v1",due_time:null,assigned_to:null,assignee_ids:[],
  microgreen_batch_id:null,microgreen_crop_id:null,planting_id:null,stage_group_id:null,stage_index:null};
const work=staffWork(today,people,[task]);
const model=defaults(work),limits=availability(work);
model.hours.a=0;
const review=reviewAssignment(balanceCrew(today,work,model,limits)!.pending[0]);
const post=(over:Record<string,unknown>={})=>POST(new Request("https://farm.test/api/admin/operations/balance",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({today,model,limits,review,confirmed:true,...over}),
}));
const q={update:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),
  single:vi.fn(async()=>({data:{id:"farm"}})),maybeSingle:vi.fn()};
beforeEach(()=>{
  vi.clearAllMocks();
  fake.auth.mockResolvedValue({ok:true,user:{id:"a"}});
  fake.preview.mockReturnValue(false);
  fake.db.mockReturnValue({from:()=>q});
  fake.load.mockResolvedValue(work);
  q.maybeSingle.mockResolvedValue({data:{id:"task",assigned_to:"b"}});
});

describe("manager crew assignment",()=>{
  it("refuses unauthorized or preview writes and unchecked submissions",async()=>{
    fake.auth.mockResolvedValueOnce({ok:false,response:new Response(null,{status:401})});
    expect((await post()).status).toBe(401);
    fake.preview.mockReturnValueOnce(true);
    expect((await post()).status).toBe(403);
    expect((await post({confirmed:false})).status).toBe(400);
    expect((await post({today:"2026-12-20"})).status).toBe(400);
    expect(fake.db).not.toHaveBeenCalled();
  });
  it("recomputes from active roles and current deadlines, hours, status and task version",async()=>{
    for(const patch of [{updated_at:"v2"},{status:"completed"},{assigned_to:"b"},{source:"planting"},
      {assignee_ids:["a"]},{due_time:"07:00"},{microgreen_batch_id:"batch"}]) {
      fake.load.mockResolvedValueOnce(staffWork(today,people,[{...task,...patch}]));
      expect((await post()).status).toBe(409);
    }
    fake.load.mockResolvedValueOnce(staffWork(today,[people[0]],[task]));
    expect((await post()).status).toBe(409);
    expect((await post({limits:{...limits,b:{daily:0,off:[]}}})).status).toBe(409);
    expect((await post({review:review+"x"})).status).toBe(409);
    expect(q.update).not.toHaveBeenCalled();
  });
  it("saves the assignee only and rejects a simultaneous edit",async()=>{
    expect((await post({due_date:"2099-01-01",status:"completed",person:"a"})).status).toBe(200);
    expect(q.update).toHaveBeenCalledWith({assigned_to:"b",assignee_ids:["b"]});
    for(const pair of [["farm_id","farm"],["id","task"],["updated_at","v1"],["status","open"],["assignee_ids","{}"]])
      expect(q.eq).toHaveBeenCalledWith(...pair);
    expect(q.is).toHaveBeenCalledWith("assigned_to",null);
    q.maybeSingle.mockResolvedValueOnce({data:null});
    expect((await post()).status).toBe(409);
  });
});
