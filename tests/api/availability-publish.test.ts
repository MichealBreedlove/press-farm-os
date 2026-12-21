import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/api-auth", () => ({ requireRole: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/fetch-all", () => ({ fetchAllRows: vi.fn() }));
vi.mock("@/lib/utils", () => ({ todayPacific: () => "2026-12-20" }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { fetchAllRows } = await import("@/lib/fetch-all");
const { POST } = await import("@/app/api/availability/route");
const req = () => new Request("http://test/api/availability", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ restaurant_id: "press", delivery_date: "2026-12-21", items: [{ item_id: "basil", status: "available" }] }),
});

describe("availability publish results", () => {
  let db: ReturnType<typeof makeSupabaseMock>;
  beforeEach(() => {
    vi.clearAllMocks();
    db = makeSupabaseMock({
      restaurants: [{ id: "press", name: "Press", slug: "press" }],
      items: [{ id: "basil", show_in_regular_menu: true }],
      delivery_dates: [{ date: "2026-12-21", ordering_open: false }],
      availability_items: [{ item_id: "basil", restaurant_id: "understudy", delivery_date: "2026-12-21", status: "limited", limited_qty: 5 }],
    });
    vi.mocked(createAdminClient).mockReturnValue(db as any);
  });
  it("does not write anything when the menu baseline cannot be read", async () => {
    vi.mocked(fetchAllRows).mockResolvedValueOnce({ data: [], error: new Error("read failed") });
    const res = await POST(req());
    expect(res.status).toBe(503);
    expect(db._calls).toHaveLength(0);
  });
  it("reports partial publication instead of success when later menus cannot be verified", async () => {
    vi.mocked(fetchAllRows)
      .mockResolvedValueOnce({ data: [{ item_id: "basil", status: "unavailable" }], error: null })
      .mockResolvedValueOnce({ data: [], error: new Error("later menu read failed") });
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, partial: true, error: expect.stringContaining("later menus could not be verified") });
    expect(db._data.availability_items.find(r => r.restaurant_id === "understudy")?.limited_qty).toBe(5);
  });
  it("reports exactly which later menu failed and keeps successful dates", async () => {
    vi.mocked(fetchAllRows)
      .mockResolvedValueOnce({ data: [{ item_id: "basil", status: "unavailable" }], error: null })
      .mockResolvedValueOnce({ data: [{ delivery_date: "2026-12-24", published_at: null }, { delivery_date: "2026-12-26", published_at: null }], error: null });
    const from = db.from.getMockImplementation()!;
    db.from.mockImplementation((table: string) => {
      const query = from(table);
      if (table === "availability_items") {
        const upsert = query.upsert.bind(query);
        query.upsert = (rows: any[], opts: any) => rows[0]?.delivery_date === "2026-12-24"
          ? Promise.resolve({ error: new Error("failed date") }) : upsert(rows, opts);
      }
      return query;
    });
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, partial: true, carried_forward: ["2026-12-26"], error: expect.stringContaining("2026-12-24") });
    expect(db._data.availability_items.find(r => r.restaurant_id === "understudy")?.limited_qty).toBe(5);
  });
});
