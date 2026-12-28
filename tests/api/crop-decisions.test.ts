import { describe, expect, it, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/meeting/crop-decisions/route");

function seed(role = "admin", value: string | null = '{"2026":{"fall:a":"no"}}') {
  const sb = makeSupabaseMock({
    profiles: [{ id: "test-admin", role, is_active: true }],
    farms: [{ id: "farm-1" }],
    farm_settings: value === null ? [] : [{ farm_id: "farm-1", key: "crop_decisions", value }],
  });
  (createAdminClient as any).mockReturnValue(sb);
  (createClient as any).mockResolvedValue(sb);
  return sb;
}
const post = async (body: unknown) => (await POST(new Request("http://test/api/meeting/crop-decisions", { method: "POST", body: JSON.stringify(body) }))).status;
const saved = (sb: any) => JSON.parse(sb._data.farm_settings.at(-1).value);

describe("POST /api/meeting/crop-decisions", () => {
  it("saves one year's answers and leaves the other years alone", async () => {
    const sb = seed();
    expect(await post({ year: 2027, answers: { "spring:b": "yes" } })).toBe(200);
    expect(saved(sb)).toEqual({ "2026": { "fall:a": "no" }, "2027": { "spring:b": "yes" } });
  });
  it("saves the first answers", async () => {
    const sb = seed("admin", null);
    expect(await post({ year: 2027, answers: { "spring:b": "no" } })).toBe(200);
    expect(saved(sb)).toEqual({ "2027": { "spring:b": "no" } });
  });
  it("refuses bad answers, a damaged record and anyone but the admin", async () => {
    seed();
    expect(await post({ year: 2027, answers: { a: "maybe" } })).toBe(400);
    expect(await post({ answers: {} })).toBe(400);
    const sb = seed("admin", "{oops");
    expect(await post({ year: 2027, answers: {} })).toBe(500);
    expect((sb as any)._data.farm_settings[0].value).toBe("{oops");
    seed("chef");
    expect(await post({ year: 2027, answers: {} })).toBe(403);
  });
});
