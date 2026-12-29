import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {POST} from "@/app/api/ai/farm-question/route";
import Page from "@/app/about/phase-8/page";

const {create,auth}=vi.hoisted(()=>({create:vi.fn(),auth:vi.fn()}));
vi.mock("@/lib/anthropic/client",()=>({HAIKU_MODEL:"test",getAnthropicClient:()=>({messages:{create}})}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:auth}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("next/navigation",()=>({notFound:()=>{throw Error("not found");}}));
vi.mock("@/app/about/phase-8/Review",()=>({default:()=>null}));

const ask=(question:string)=>POST(new Request("https://example.invalid/api/ai/farm-question",{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question,privateRecords:["hidden data"]}),
}));
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("VERCEL_ENV","production");auth.mockResolvedValue({ok:true,user:{id:"manager"}});});
afterEach(()=>vi.unstubAllEnvs());

describe("manager questions and preview isolation",()=>{
  it("keeps samples out of production and refuses AI requests from previews",async()=>{
    await expect(Page({searchParams:Promise.resolve({})})).rejects.toThrow("not found");
    vi.stubEnv("VERCEL_ENV","preview");
    expect((await ask("Which seeds?")).status).toBe(403);
    expect(create).not.toHaveBeenCalled();
    expect((await Page({searchParams:Promise.resolve({view:"field"})})).props.view).toBe("field");
  });
  it("rejects missing authority and excessively long questions",async()=>{
    auth.mockResolvedValueOnce({ok:false,response:new Response(null,{status:403})});
    expect((await ask("What should I harvest?")).status).toBe(403);
    expect((await ask("x".repeat(281))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
  it("sends only a question and ignores provider prose or unsupported actions",async()=>{
    const question="What do I pick today?";
    const intent={topic:"harvest",horizon:"today",crop:""};
    create.mockResolvedValueOnce({content:[{type:"text",text:JSON.stringify({...intent,order:"fake"})}]});
    expect(await (await ask(question)).json()).toEqual({intent});
    expect(create.mock.calls[0][0].messages).toEqual([{role:"user",content:question}]);
    create.mockResolvedValueOnce({content:[{type:"text",text:'{"topic":"save"}'}]});
    expect((await ask(question)).status).toBe(422);
  });
  it("preserves local guidance if the provider fails",async()=>{
    create.mockRejectedValueOnce(new Error("internal details"));
    const result=await ask("Harvest?");
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("internal details");
  });
});
