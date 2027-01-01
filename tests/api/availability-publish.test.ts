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
  it("leaves the baseline untouched when later menus cannot be verified", async () => {
    vi.mocked(fetchAllRows)
      .mockResolvedValueOnce({ data: [{ item_id: "basil", status: "unavailable" }], error: null })
      .mockResolvedValueOnce({ data: [], error: new Error("later menu read failed") });
    const res = await POST(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, partial: false });
    expect(db._calls).toHaveLength(0);
  });
  it("publishes all dates in one atomic batch and retries the same full change", async () => {
    const stamp = "2026-12-10T12:00:00Z";
    function reads() {
      vi.mocked(fetchAllRows)
        .mockResolvedValueOnce({ data: [{ item_id: "basil", status: "unavailable" }], error: null })
        .mockResolvedValueOnce({ data: [{ item_id: "basil", delivery_date: "2026-12-24", published_at: null },
          { item_id: "basil", delivery_date: "2026-12-26", published_at: stamp }], error: null });
    }
    const from = db.from.getMockImplementation()!;
    const batches: string[][] = [];
    db.from.mockImplementation((table: string) => {
      const query = from(table);
      if (table === "availability_items") {
        const upsert = query.upsert.bind(query);
        query.upsert = (rows: any[], opts: any) => {
          batches.push(rows.map(row => row.delivery_date));
          return batches.length === 1 ? Promise.resolve({error:new Error("failed date")}) : upsert(rows,opts);
        };
      }
      return query;
    });
    reads();
    expect((await POST(req())).status).toBe(503);
    expect(db._data.availability_items).toHaveLength(1);
    reads();
    const res = await POST(req());
    expect(res.status).toBe(200);
    const dates = ["2026-12-21","2026-12-24","2026-12-26"];
    expect(batches).toEqual([dates,dates]);
    expect(db._data.availability_items.find(r => r.delivery_date === dates[2])?.published_at).toBe(stamp);
    expect(db._data.availability_items.find(r => r.restaurant_id === "understudy")?.limited_qty).toBe(5);
  });
});
