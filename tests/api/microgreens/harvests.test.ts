import { describe, it, expect, vi } from "vitest";
import { makeSupabaseMock } from "../../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/microgreens/harvests/route");

// The transaction itself (including both harvest types and retries) runs in
// tests/qa/growing-integrity.sql. Verify the HTTP contract here.
describe("POST /api/microgreens/harvests", () => {
  function setup(result: { data: unknown; error: unknown }) {
    const sb = makeSupabaseMock({ profiles: [{ id: "test-admin", role: "admin" }] });
    const rpc = vi.fn(() => ({ single: vi.fn().mockResolvedValue(result) }));
    (createAdminClient as any).mockReturnValue({ ...sb, rpc });
    (createClient as any).mockResolvedValue(sb);
    return { sb, rpc };
  }
  const post = (body: object) => POST(new Request("http://test/x", { method: "POST", body: JSON.stringify(body) }));

  it("sends the cut and request ID to one transaction, including legacy ounces", async () => {
    const { sb, rpc } = setup({ data: { id: "cut" }, error: null });
    const response = await post({ tray_id: "tray", yield_oz: 8, cut_request_id: "token" });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ harvest: { id: "cut" } });
    expect(rpc).toHaveBeenCalledWith("record_microgreen_cut", {
      p_tray: "tray", p_quantity: 8, p_unit: "oz", p_delivery: null, p_restaurant: null, p_notes: null, p_request: "token",
    });
    expect(sb._calls).toHaveLength(0);
  });

  it.each([["23514",409],["23505",409],["P0002",404],["08006",503]] as const)(
    "never reports success for database result %s", async (code, status) => {
      setup({ data: null, error: { code, message: "Conflicting cut" } });
      expect((await post({ tray_id: "tray", quantity: 1, unit: "lg" })).status).toBe(status);
    },
  );

  it("rejects zero quantities before recording the cut", async () => {
    const { rpc } = setup({ data: null, error: null });
    expect((await post({ tray_id: "tray", quantity: 0 })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
