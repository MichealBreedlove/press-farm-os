import { beforeEach,describe,expect,it,vi } from "vitest";
import { POST } from "@/app/api/admin/operations/crew/route";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { reviewKey } from "@/lib/operations/crew";
import { loadCrew } from "@/lib/operations/crew-server";
import { demoCrew } from "./operations-crew-fixture";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api-auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("@/lib/operations/preview", () => ({ previewOnly:vi.fn() }));
vi.mock("@/lib/operations/crew-server", () => ({ loadCrew:vi.fn() }));

const crew = demoCrew("2026-12-21");
const insert = vi.fn();
const save = (patch = {}) => POST(new Request("https://example.org/api/admin/operations/crew", {
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
    review:reviewKey(crew.suggestions[0]),personId:"alex",...patch,
  }),
}));
const stored = (result: unknown) => ({select:() => ({single:async () => result})});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(previewOnly).mockReturnValue(false);
  vi.mocked(requireAdmin).mockResolvedValue({ok:true,user:{id:"admin"}} as Awaited<ReturnType<typeof requireAdmin>>);
  vi.mocked(loadCrew).mockResolvedValue(crew);
  vi.mocked(createAdminClient).mockReturnValue({
    from:(table:string) => table === "farms" ? stored({data:{id:"farm"}}) : {insert},
  } as unknown as ReturnType<typeof createAdminClient>);
  insert.mockReturnValue(stored({data:{id:"new"}}));
});

describe("crew assignment authorization", () => {
  it("blocks preview and non-admin saves before creating a privileged client", async () => {
    vi.mocked(previewOnly).mockReturnValue(true);
    expect((await save()).status).toBe(403);
    vi.mocked(previewOnly).mockReturnValue(false);
    vi.mocked(requireAdmin).mockResolvedValue({ok:false,response:new Response(null,{status:403})} as Awaited<ReturnType<typeof requireAdmin>>);
    expect((await save()).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("rejects a stale review and an inactive or forged assignee", async () => {
    expect((await save({review:"stale"})).status).toBe(409);
    expect((await save({personId:"inactive"})).status).toBe(409);
    vi.mocked(loadCrew).mockResolvedValue({...crew,people:crew.people.filter(p => p.id !== "admin")});
    expect((await save()).status).toBe(403);
    expect(insert).not.toHaveBeenCalled();
  });
  it("derives fields from farm records and never overwrites a racing assignment", async () => {
    expect((await save({title:"wrong",status:"completed",farm_id:"other"})).status).toBe(201);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      title:crew.suggestions[0].title, status:"open", farm_id:"farm", assignee_ids:["alex"],
      generator_key:"crew:harvest:p1",source_ref:expect.objectContaining({approved_by:"admin"}),
    }));
    insert.mockReturnValue(stored({error:{code:"23505"}}));
    expect((await save()).status).toBe(409);
  });
});
