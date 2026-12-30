import { beforeEach,it,expect,vi } from "vitest";
import { POST } from "@/app/api/admin/operations/soil/route";
import { sampleFieldGuide } from "@/lib/operations/field-guide";

const {auth,client,preview}=vi.hoisted(()=>({auth:vi.fn(),client:vi.fn(),preview:vi.fn()}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:client}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:preview}));
vi.mock("@/lib/utils",async importOriginal=>({...await importOriginal<typeof import("@/lib/utils")>(),todayPacific:()=>"2027-01-15"}));

const entry={id:"d199c9e4-ba1c-46a5-b038-0a4a88ab2c7a",row:"1-regular-1",day:"2027-01-03",ph:6.6,organic:null,notes:""};
const send=(patch={},origin="https://farm.test")=>POST(new Request("https://farm.test/api/admin/operations/soil",{
  method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify({...entry,...patch})}));
const settings={eq:vi.fn(),insert:vi.fn(),select:vi.fn(),maybeSingle:vi.fn(),single:vi.fn()};
const value=JSON.stringify(entry);
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({ok:true,user:{id:"manager"}});
  preview.mockReturnValue(false);
  for (const method of [settings.eq,settings.insert,settings.select]) method.mockReturnValue(settings);
  settings.maybeSingle.mockResolvedValue({data:sampleFieldGuide().setting});
  settings.single.mockResolvedValue({data:{value}});
  const farm={select:()=>({single:async()=>({data:{id:"farm"}})})};
  client.mockReturnValue({from:(table:string)=>{
    if (table==="farms") return farm;
    expect(table).toBe("farm_settings");
    return settings;
  }});
});

it("gates preview, foreign origins, invalid observations and unsigned users before opening the database",async()=>{
  preview.mockReturnValueOnce(true);
  expect((await send()).status).toBe(403);
  expect((await send({},"https://other.test")).status).toBe(403);
  expect((await send({ph:15})).status).toBe(422);
  auth.mockResolvedValueOnce({ok:false,response:new Response(null,{status:401})});
  expect((await send()).status).toBe(401);
  expect(client).not.toHaveBeenCalled();
});
it("derives the farm, checks the saved row and only appends a soil entry",async()=>{
  expect((await send({farm_id:"other",key:"field_layout",value:"replacement"})).status).toBe(200);
  expect(client).toHaveBeenCalledWith("manager");
  expect(settings.eq).toHaveBeenCalledWith("farm_id","farm");
  expect(settings.eq).toHaveBeenCalledWith("key","field_layout");
  expect(settings.insert).toHaveBeenCalledWith({farm_id:"farm",key:"ops_soil_v1_"+entry.id,value});
});
it("blocks stale or unverifiable locations",async()=>{
  expect((await send({row:"1-regular-5"})).status).toBe(409);
  settings.maybeSingle.mockResolvedValueOnce({error:{code:"offline"}});
  expect((await send()).status).toBe(503);
  expect(settings.insert).not.toHaveBeenCalled();
});
it("accepts a retry only when the previous entry matches exactly",async()=>{
  const collision={error:{code:"23505"}};
  settings.single.mockResolvedValueOnce(collision);
  expect((await send()).status).toBe(200);
  settings.single.mockResolvedValueOnce(collision);
  expect((await send({organic:5})).status).toBe(409);
  expect(settings.eq).toHaveBeenCalledWith("key","ops_soil_v1_"+entry.id);
});
