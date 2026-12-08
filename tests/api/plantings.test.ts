import { describe, it, expect, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/plantings/route");
const { PATCH } = await import("@/app/api/plantings/[id]/route");

function seed(extra: Record<string, unknown[]> = {}) {
  const sb = makeSupabaseMock({
    profiles: [{ id: "test-admin", role: "admin" }],
    farms: [{ id: "farm-1" }],
    plantings: [],
    ...extra,
  });
  (createAdminClient as any).mockReturnValue(sb);
  (createClient as any).mockResolvedValue(sb);
  return sb;
}

const post = (body: unknown) =>
  POST(new Request("http://test/api/plantings", { method: "POST", body: JSON.stringify(body) }));

describe("POST /api/plantings", () => {
  it("saves a planting under the farm — the client never sends farm_id", async () => {
    const sb = seed();
    const res = await post({
      crop_name: "Sugar Snap Peas",
      sow_date: "2027-02-10",
      harvest_start: "2027-04-11",
      harvest_end: "2027-05-15",
      location_place: "farm",
      location_quadrant: 2,
      location_rows: "1-6",
      farm_id: "someone-elses-farm",
    });
    expect(res.status).toBe(200);
    expect(sb._data.plantings).toHaveLength(1);
    expect(sb._data.plantings[0]).toMatchObject({
      farm_id: "farm-1",
      crop_name: "Sugar Snap Peas",
      season: 2027,
      location_quadrant: 2,
      location_rows: "1-6",
    });
  });

  it("turns a repeat into that many sowings, spaced apart", async () => {
    const sb = seed();
    const res = await post({
      crop_name: "Radish",
      sow_date: "2026-12-21",
      harvest_start: "2027-01-18",
      harvest_end: "2027-02-01",
      repeat: { everyDays: 14, count: 4 },
    });
    expect(res.status).toBe(200);
    expect(sb._data.plantings.map((p: any) => [p.sow_date, p.harvest_start, p.season, p.farm_id])).toEqual([
      ["2026-12-21", "2027-01-18", 2026, "farm-1"],
      ["2027-01-04", "2027-02-01", 2027, "farm-1"],
      ["2027-01-18", "2027-02-15", 2027, "farm-1"],
      ["2027-02-01", "2027-03-01", 2027, "farm-1"],
    ]);
    expect((await res.json()).data).toHaveLength(4);
  });

  it("adds a list of plantings in one save — a season copied forward", async () => {
    const sb = seed();
    const one = (crop: string, sow: string) => ({
      crop_name: crop,
      sow_date: sow,
      harvest_start: null,
      harvest_end: null,
      status: "planned",
      tasks_on: false,
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4",
    });
    const res = await post({ plantings: [one("Radish", "2027-11-22"), one("Turnip", "2028-01-03")] });
    expect(res.status).toBe(200);
    expect(sb._data.plantings.map((p: any) => [p.crop_name, p.season, p.farm_id, p.status])).toEqual([
      ["Radish", 2027, "farm-1", "planned"],
      ["Turnip", 2028, "farm-1", "planned"],
    ]);
    expect((await res.json()).data).toHaveLength(2);
  });

  it("saves none of a list when one planting in it is bad", async () => {
    const sb = seed();
    const res = await post({ plantings: [{ crop_name: "Radish", sow_date: "2027-11-22" }, { crop_name: "", sow_date: "2027-11-22" }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Planting 2/);
    expect(sb._data.plantings).toHaveLength(0);
  });

  it("rejects a planting with no crop name and saves nothing", async () => {
    const sb = seed();
    const res = await post({ sow_date: "2027-02-10" });
    expect(res.status).toBe(400);
    expect(sb._data.plantings).toHaveLength(0);
  });
});

describe("PATCH /api/plantings/[id]", () => {
  const patch = (id: string, body: unknown) =>
    PATCH(new Request(`http://test/api/plantings/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
      params: Promise.resolve({ id }),
    });

  it("changes only the fields sent", async () => {
    const sb = seed({
      plantings: [{ id: "p1", farm_id: "farm-1", crop_name: "Radish", status: "planned", sow_date: "2027-03-01", season: 2027 }],
    });
    const res = await patch("p1", { status: "planted", sow_date: "2027-03-03", farm_id: "nope" });
    expect(res.status).toBe(200);
    expect(sb._data.plantings[0]).toMatchObject({
      id: "p1",
      farm_id: "farm-1",
      crop_name: "Radish",
      status: "planted",
      sow_date: "2027-03-03",
    });
  });

  it("refuses an unknown status and an empty change", async () => {
    seed({ plantings: [{ id: "p1", farm_id: "farm-1", crop_name: "Radish", status: "planned" }] });
    expect((await patch("p1", { status: "exploded" })).status).toBe(400);
    expect((await patch("p1", { farm_id: "nope" })).status).toBe(400);
  });
});
