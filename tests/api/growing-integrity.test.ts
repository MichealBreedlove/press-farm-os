import { describe, expect, it, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { DELETE, PATCH } = await import("@/app/api/seeds/[seedId]/route");
const { regenerateMicrogreensTasks } = await import("@/lib/tasks/regenerate-microgreens");
const { regenerateRecurringItemTasks } = await import("@/lib/tasks/regenerate-recurring");
const { getMicrogreenWindows } = await import("@/lib/forecasting/fetch");

function setup(extra: Record<string, any[]> = {}) {
  const db = makeSupabaseMock({
    profiles: [{ id: "test-admin", role: "admin" }],
    seeds: [{ id: "seed", quantity_unit: "packets", initial_quantity: 2 }],
    ...extra,
  });
  const rpc = vi.fn().mockResolvedValue({ data: { inserted: 1, superseded: 0 }, error: null });
  const admin = Object.assign(db, { rpc });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  const session = makeSupabaseMock({ profiles: [{ id: "test-admin", role: "admin" }] });
  vi.mocked(createClient).mockResolvedValue(session as never);
  return admin;
}

const ctx = { params: Promise.resolve({ seedId: "seed" }) };
const remove = () => DELETE(new Request("http://test/seed", { method: "DELETE" }), ctx);

describe("seed history", () => {
  it("leaves the lot untouched on an unavailable count", async () => {
    const db = setup();
    const builder = db.from("seed_sowings");
    builder.limit.mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    db.from.mockReturnValueOnce(builder);
    expect((await remove()).status).toBe(503);
    expect(builder.limit).toHaveBeenCalledWith(1);
    expect(db._data.seeds).toHaveLength(1);
  });
  it.each(["seed_sowings", "seed_germination_tests"])("keeps the lot when %s has records", async table => {
    const db = setup({ [table]: [{ seed_id: "seed" }] });
    expect((await remove()).status).toBe(409);
    expect(db._data.seeds).toHaveLength(1);
  });
  it("preserves previously logged packets when the form switches to seeds", async () => {
    const db = setup({ seed_sowings: [{ seed_id: "seed", amount_used: 1 }] });
    const res = await PATCH(new Request("http://test/seed", { method: "PATCH",
      body: JSON.stringify({ quantity_unit: "seeds", initial_quantity: 200 }) }), ctx);
    expect(res.status).toBe(409);
    expect(db._data.seeds[0]).toMatchObject({ quantity_unit: "packets", initial_quantity: 2 });
  });
});

const now = new Date("2026-12-31T00:01:00Z"); // Dec 30, 4:01 p.m. in the field

describe("complete and scoped growing schedules", () => {
  it("aborts without writes after an incomplete crop read", async () => {
    const db = setup();
    const builder = db.from("microgreen_crops");
    builder.range.mockResolvedValue({ data: null, error: { message: "read failed" } });
    db.from.mockReturnValueOnce(builder);
    await expect(regenerateMicrogreensTasks(db as never, "farm", now)).rejects.toThrow(/incomplete/);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db._calls).toHaveLength(0);
  });

  it("includes the second page of batches when counting partially sown trays", async () => {
    const db = setup({
      delivery_dates: [{ date: "2027-01-06" }],
      microgreen_crops: [{ id: "crop", farm_id: "farm", name: "Pea", is_active: true, ideal_harvest_day: 7, yield_per_tray: {lg: 4} }],
      microgreen_demand: [{ id: "d", crop_id: "crop", day_of_week: 3, target_quantity: 16, target_unit: "lg" }],
      microgreen_batches: [...Array.from({length:1000}, (_, i) => ({ id: "a" + i, crop_id: "x" })),
        { id: "z", crop_id: "crop", planned_harvest_date: "2027-01-06" }],
      microgreen_trays: ["one","two"].map(id => ({ id, batch_id: "z", status: "light", sow_date: "2026-12-30" })),
    });
    await regenerateMicrogreensTasks(db as never, "farm", now);
    expect(db.rpc).toHaveBeenCalledWith("reconcile_growing_tasks", expect.objectContaining({
      p_farm: "farm", p_source: "microgreens-auto", p_rows: [expect.objectContaining({
        title: "Sow 2 trays Pea", source_ref: expect.objectContaining({ trays_to_sow: 2, trays_in_flight: 2 }),
      })],
    }));
  });

  it("passes active schedule identity outside the generation window", async () => {
    const db = setup({ items: [{ id: "item", name: "Pea", farm_id: "farm", recurring_sow_active: true,
      recurring_sow_anchor_date: "2026-12-16", recurring_sow_interval_days: 14 }] });
    await regenerateRecurringItemTasks(db as never, "farm", new Date("2026-12-31T12:00:00Z"));
    const input = db.rpc.mock.calls[0][1];
    expect(input.p_active).toEqual(["item"]);
    expect(input.p_rows[0].due_date).toBe("2027-01-13");
  });
});

describe("remaining greenhouse supply", () => {
  it("shows only live trays in forecast windows and removes empty batches", async () => {
    const db = setup({ microgreen_batches: [{
      id: "b", crop_id: "p", sow_date: "2026-12-30", planned_harvest_date: "2027-01-06", tray_count: 4,
      trays: ["lost", "terminated", "lost", "light"].map(status => ({status})),
      crop: {id: "p", name: "Pea", ideal_harvest_day: 7, yield_per_tray: {lg: 4}},
    }] });
    const windows = () => getMicrogreenWindows("2026-12-30", "2027-01-10");
    expect(await windows()).toMatchObject([{ trayCount: 1, estimate: "4 LG" }]);
    db._data.microgreen_batches[0].trays[3].status = "lost";
    expect(await windows()).toHaveLength(0);
  });
});
