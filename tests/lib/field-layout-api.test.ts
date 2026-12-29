import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/settings/field-layout/route";
import { sampleFieldGuide } from "@/lib/operations/field-guide";

const { auth, client, preview, read }=vi.hoisted(()=>({auth:vi.fn(),client:vi.fn(),preview:vi.fn(),read:vi.fn()}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:client}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:preview}));
vi.mock("@/lib/operations/field-guide-server",()=>({loadFieldGuide:read}));

const layout={quadrants:{1:{rows:3,rowFeet:20},3:{rows:4,rowFeet:25}}};
const send=(expected:unknown=sampleFieldGuide().setting,proposed:unknown=layout)=>POST(
  new Request("http://localhost/api/settings/field-layout",{method:"POST",body:JSON.stringify({expected,layout:proposed})}));
const table={update:vi.fn(),insert:vi.fn(),eq:vi.fn(),select:vi.fn(),maybeSingle:vi.fn()};
beforeEach(()=>{
  vi.resetAllMocks();
  auth.mockResolvedValue({ok:true,user:{id:"manager"}});
  preview.mockReturnValue(false);
  client.mockReturnValue({from:(name:string)=>{expect(name).toBe("farm_settings");return table;}});
  read.mockResolvedValue({farmId:"farm",initial:sampleFieldGuide()});
  for (const action of [table.update,table.insert,table.eq,table.select]) action.mockReturnValue(table);
  table.maybeSingle.mockResolvedValue({data:{value:JSON.stringify(layout)}});
});

it("blocks preview and non-manager writes before reading settings",async()=>{
  preview.mockReturnValue(true);
  expect((await send()).status).toBe(403);
  auth.mockResolvedValue({ok:false,response:new Response(null,{status:401})});
  expect((await send()).status).toBe(401);
  expect(client).not.toHaveBeenCalled();
});

it("rechecks the saved layout and all booked rows before editing",async()=>{
  expect((await send(null)).status).toBe(409);
  expect((await send(sampleFieldGuide().setting,{quadrants:{...layout.quadrants,3:{rows:2,rowFeet:25}}})).status).toBe(422);
  read.mockRejectedValue(new Error("incomplete"));
  expect((await send()).status).toBe(503);
  expect(table.update).not.toHaveBeenCalled();
});

it("updates one installation and refuses a collision at write time",async()=>{
  expect((await send()).status).toBe(200);
  expect(client).toHaveBeenCalledWith("manager");
  expect(table.eq).toHaveBeenCalledWith("farm_id","farm");
  expect(table.eq).toHaveBeenCalledWith("key","field_layout");
  expect(table.eq).toHaveBeenCalledWith("value",sampleFieldGuide().setting?.value);
  table.maybeSingle.mockResolvedValue({data:null});
  expect((await send()).status).toBe(409);
  expect(table.insert).not.toHaveBeenCalled();
});

it("does not overwrite a concurrent first save",async()=>{
  read.mockResolvedValue({farmId:"farm",initial:{...sampleFieldGuide(),setting:null}});
  table.maybeSingle.mockResolvedValue({error:{code:"23505"}});
  expect((await send(null,{quadrants:{...layout.quadrants,2:{rows:4,rowFeet:20},4:{rows:3,rowFeet:20}}})).status).toBe(409);
  expect(table.insert).toHaveBeenCalledOnce();
  expect(table.update).not.toHaveBeenCalled();
});
