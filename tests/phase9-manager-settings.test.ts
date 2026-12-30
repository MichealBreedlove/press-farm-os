import { vi, describe, it, expect, beforeEach } from "vitest";
import { POST as rackPost } from "@/app/api/settings/route";
import { POST as packetPost } from "@/app/api/admin/operations/seed-packets/route";

const mocks=vi.hoisted(()=>({auth:vi.fn(),admin:vi.fn(),preview:vi.fn()}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:mocks.auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:mocks.admin}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:mocks.preview}));
vi.mock("@/lib/constants",()=>({SEEDS_ENABLED:true}));

const itemId="33333333-3333-4333-8333-333333333333";
const trays=[{shelves:2,dark:1,trays:4}];
const rack={settings:{greenhouse_racks:JSON.stringify(trays)},previousRacks:[]};
const packet={itemId,variety:null,terms:{seeds:50,days:7,vendor:"Sample",cents:123},previous:null};
const request=(body:unknown)=>new Request("https://farm.test/api/test",{method:"POST",
  headers:{"content-type":"application/json"},body:JSON.stringify(body)});

function database(race=false){
  let saved:{key:string;value:string;updated_at:string}|null=null;
  const writes:string[]=[];
  const from=(table:string)=>{
    const where:Record<string,string>={};
    let next="";
    let insert=false;
    const q={
      select:()=>q,eq:(k:string,v:string)=>{where[k]=v;return q;},
      single:async()=>({data:{id:"farm"}}),
      update:({value}:{value:string})=>{next=value;return q;},
      insert:({value,key,farm_id}:{value:string;key:string;farm_id:string})=>{
        where.farm_id=farm_id;where.key=key;next=value;insert=true;return q;
      },
      maybeSingle:async()=>{
        expect(where.farm_id).toBe("farm");
        if(table==="items") return {data:{id:itemId}};
        if(!next)return {data:saved};
        if(insert && (saved || race))return {error:{code:"23505"}};
        if(!insert && where.updated_at!==saved?.updated_at)return {data:null};
        writes.push(where.key);
        saved={key:where.key,value:next,updated_at:"t"+writes.length};
        return {data:saved};
      },
    };
    return q;
  };
  mocks.admin.mockReturnValue({from});
  return writes;
}

beforeEach(()=>{
  mocks.admin.mockReset();
  mocks.auth.mockResolvedValue({ok:true,user:{id:"admin"}});
  mocks.preview.mockReturnValue(false);
});
describe("greenhouse and packet settings",()=>{
  it("requires a manager and rejects preview writes before opening storage",async()=>{
    mocks.auth.mockResolvedValue({ok:false,response:new Response(null,{status:401})});
    expect((await packetPost(request(packet))).status).toBe(401);
    expect((await rackPost(request(rack))).status).toBe(401);
    mocks.auth.mockResolvedValue({ok:true,user:{id:"admin"}});
    mocks.preview.mockReturnValue(true);
    expect((await packetPost(request(packet))).status).toBe(403);
    expect((await rackPost(request(rack))).status).toBe(403);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("keeps the saved racks when measurements are stale or malformed",async()=>{
    const writes=database();
    expect((await rackPost(request(rack))).status).toBe(200);
    expect((await rackPost(request(rack))).status).toBe(409);
    expect((await rackPost(request({...rack,previousRacks:trays}))).status).toBe(200);
    expect((await rackPost(request({...rack,settings:{greenhouse_racks:"[]"}}))).status).toBe(400);
    expect(writes).toEqual(["greenhouse_racks","greenhouse_racks"]);
  });
  it("rejects insert races and stale packet terms without overwriting the winner",async()=>{
    expect(database(true)).toHaveLength(0);
    expect((await packetPost(request(packet))).status).toBe(409);
    const writes=database();
    expect((await packetPost(request(packet))).status).toBe(200);
    expect((await packetPost(request(packet))).status).toBe(409);
    expect((await packetPost(request({...packet,previous:packet.terms,terms:{...packet.terms,days:10}}))).status).toBe(200);
    expect(writes).toHaveLength(2);
    expect(writes[0]).toContain("seed-packet-v1:");
    expect((await packetPost(request({...packet,itemId:"invalid"}))).status).toBe(400);
  });
});
