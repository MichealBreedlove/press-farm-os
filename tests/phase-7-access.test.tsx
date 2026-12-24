import { afterEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/about/phase-7/page";
import { POST } from "@/app/api/auth/signup/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { samplePlan } from "@/app/about/phase-7/examples";
import { balances } from "@/lib/planning/plan";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("missing"); } }));
vi.mock("@/app/about/phase-7/Review", () => ({ Review: () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn(async () => ({ ok: true })) }));

const page = (view?: string | string[]) => Page({ searchParams: Promise.resolve({ view }) });
const signup = (data: unknown) => POST(new Request("https://example.test/api/auth/signup", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
}));
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("review isolation", () => {
  it.each(["production", "development", "", undefined])("hides the sample route on %s", async env => {
    vi.stubEnv("VERCEL_ENV", env);
    await expect(page("stock")).rejects.toThrow("missing");
  });
  it("allows samples only on preview and rejects signups before administrative access", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await page("planting")).props).toMatchObject({ view: "planting" });
    expect((await page(["stock","team"])).props.view).toBeUndefined();
    expect((await signup({})).status).toBe(403);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
  it("uses the farm estimator for both example weeks", () => {
    const plan = samplePlan();
    expect(plan.demo).toBe(true);
    for (const week of [0,3]) {
      expect(balances(plan,week)).toMatchObject([{need:18,booked:18,supply:12,status:"Short"}]);
    }
  });
  it("requires a kitchen, even when other details look complete", async () => {
    vi.stubEnv("VERCEL_ENV","production");
    const form = { full_name:"Demo", email:"demo@example.test", password:"test-form-only" };
    for (const data of [null, form, { ...form, restaurant_id:" " }, { ...form, restaurant_id:1 }]) {
      expect((await signup(data)).status).toBe(400);
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});
