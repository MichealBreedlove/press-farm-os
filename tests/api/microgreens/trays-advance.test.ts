import { describe, it, expect, vi } from "vitest";
import { makeSupabaseMock } from "../../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/microgreens/trays/[id]/advance/route");

describe("POST /api/microgreens/trays/:id/advance", () => {
  it("does not resurrect a tray cut or lost during an advance", async () => {
    const sb = makeSupabaseMock({
      profiles: [{ id: "test-admin", role: "admin" }],
      microgreen_trays: [{ id: "t1", batch_id: "b1", status: "terminated" }],
      microgreen_batches: [{ id: "b1", crop_id: "c1" }],
      microgreen_crops: [{ id: "c1" }],
    });
    const read = sb.from("microgreen_trays");
    read.maybeSingle.mockResolvedValue({ data: { id: "t1", batch_id: "b1", status: "light" }, error: null });
    const from = vi.fn((table: string) => sb.from(table)).mockReturnValueOnce(read);
    (createAdminClient as any).mockReturnValue({ ...sb, from });
    (createClient as any).mockResolvedValue(makeSupabaseMock({profiles: [{ id: "test-admin", role: "admin" }]}));
    const res = await POST(new Request("http://test/x", { method: "POST" }), { params: Promise.resolve({ id: "t1" }) });
    expect(res.status).toBe(409);
    expect(sb._data.microgreen_trays[0].status).toBe("terminated");
  });

  it("advances blackout -> light and sets light_start", async () => {
    const sb = makeSupabaseMock({
      profiles: [{ id: "test-admin", role: "admin" }],
      microgreen_trays: [{
        id: "t1", batch_id: "b1", status: "blackout",
        sow_date: "2026-05-14", blackout_start: "2026-05-14",
      }],
      microgreen_batches: [{ id: "b1", crop_id: "c1" }],
      microgreen_crops: [{
        id: "c1", name: "Broccoli", keep_in_blackout: false,
        blackout_days: 3, ideal_harvest_day: 10,
      }],
    });
    (createAdminClient as any).mockReturnValue(sb);
    (createClient as any).mockResolvedValue(sb);

    const req = new Request("http://test/x", { method: "POST" });
    const res = await POST(req, { params: Promise.resolve({ id: "t1" }) });
    expect(res.status).toBe(200);
    const tray = sb._data.microgreen_trays[0];
    expect(tray.status).toBe("light");
    expect(tray.light_start).toBeTruthy();
  });
});
