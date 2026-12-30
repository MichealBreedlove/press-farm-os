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

describe("seed used by a sowing (build 5)", () => {
  const patch = (id: string, body: unknown) =>
    PATCH(new Request(`http://test/api/plantings/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
      params: Promise.resolve({ id }),
    });
  const RADISH = "33333333-3333-4333-8333-333333333333";
  const LOT = "44444444-4444-4444-8444-444444444444";
  const planting = (over: Record<string, unknown> = {}) => ({
    id: "p1",
    farm_id: "farm-1",
    crop_name: "Radish",
    item_id: RADISH,
    seed_id: LOT,
    status: "planned",
    sow_date: "2026-12-21",
    harvest_start: "2027-01-18",
    harvest_end: "2027-02-01",
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4-5",
    bed_feet: 5,
    season: 2026,
    ...over,
  });
  const world = (lotUnit: string, over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) =>
    seed({
      plantings: [planting(over)],
      items: [{ id: RADISH, farm_id:"farm-1", name: "Radish", seeds_per_row_ft: 24, seeds_per_cell: null, standard_tasks: [], ...item }],
      seeds: [{ id: LOT, farm_id:"farm-1", item_id:RADISH, variety: "Cherry Belle", quantity_unit: lotUnit }],
      seed_sowings: [],
      farm_tasks: [],
      farm_settings: [],
    });

  it("takes the amount given off the lot when the sowing is marked done — once", async () => {
    const sb = world("packets");
    const res = await patch("p1", { status: "planted", sow_date: "2026-12-22", seed_used: 0.5 });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.notice).toBeNull();
    expect(json.seedLog).toMatchObject({ planting_id: "p1", seed_id: LOT, amount_used: 0.5, sown_on: "2026-12-22" });
    expect(sb._data.seed_sowings).toHaveLength(1);

    // A later step does not take seed again.
    await patch("p1", { status: "harvesting" });
    expect(sb._data.seed_sowings).toHaveLength(1);
  });

  it("works the amount out itself when the lot is counted in seeds", async () => {
    const sb = world("seeds");
    const json = await (await patch("p1", { status: "planted" })).json();
    // 5 ft of each of 2 rows × 24 seeds a foot.
    expect(sb._data.seed_sowings[0]).toMatchObject({ seed_id: LOT, planting_id: "p1", amount_used: 240, sown_on: "2026-12-21" });
    expect(json.seedLog.amount_used).toBe(240);
  });

  it("says so instead of guessing when the amount is not known", async () => {
    const sb = world("oz");
    const json = await (await patch("p1", { status: "planted" })).json();
    expect(sb._data.seed_sowings).toHaveLength(0);
    expect(json.notice).toMatch(/no seed was taken off Cherry Belle/);
    expect(json.seedLog).toBeNull();
    // Same for a lot in seeds when the crop has no seeds per foot.
    const sb2 = world("seeds", {}, { seeds_per_row_ft: null });
    expect((await (await patch("p1", { status: "planted" })).json()).notice).toMatch(/not known/);
    expect(sb2._data.seed_sowings).toHaveLength(0);
  });

  it("debits confirmed cells by the saved rate, regardless of field footage",async()=>{
    const sb=world("seeds",{transplant_date:"2027-01-04",quantity:24,quantity_unit:"plants"},{seeds_per_cell:2});
    expect((await (await patch("p1",{status:"planted"})).json()).notice).toBeNull();
    expect(sb._data.seed_sowings).toMatchObject([{id:"p1",planting_id:"p1",seed_id:LOT,amount_used:48}]);
  });
  it("never debits stock using fallback row lengths or an unknown tray count",async()=>{
    for (const over of [{bed_feet:null}, {transplant_date:"2027-01-04",quantity_unit:"row_ft",quantity:10}]) {
      const sb=world("seeds",over,{seeds_per_cell:2});
      expect((await (await patch("p1",{status:"planted"})).json()).notice).toMatch(/not known/);
      expect(sb._data.seed_sowings).toEqual([]);
    }
    const sb=world("seeds",{bed_feet:null});
    sb._data.farm_settings.push({farm_id:"farm-1",key:"field_layout",value:JSON.stringify({quadrants:{1:{rows:12,rowFeet:15}}})});
    expect((await (await patch("p1",{status:"planted"})).json()).notice).toBeNull();
    expect(sb._data.seed_sowings[0].amount_used).toBe(720);
  });
  it("declines an amount that rounds to zero without undoing the sowing",async()=>{
    const sb=world("g",{transplant_date:"2027-01-04",quantity:4,quantity_unit:"plants"},{seeds_per_cell:1});
    sb._data.seeds[0].seeds_per_unit=1000;
    const json=await (await patch("p1",{status:"planted"})).json();
    expect(json.notice).toMatch(/two decimals/);
    expect(json.data.status).toBe("planted");
    expect(sb._data.seed_sowings).toEqual([]);
  });
  it("never duplicates a zero or mismatched entry",async()=>{
    for (const entry of [{seed_id:"other",amount_used:10},{seed_id:LOT,amount_used:0}]) {
      const sb=world("seeds");
      sb._data.seed_sowings.push({id:"original",planting_id:"p1",sown_on:"2026-12-21",...entry});
      expect((await (await patch("p1",{status:"planted"})).json()).notice).toMatch(/linked seed log/);
      expect(sb._data.seed_sowings).toHaveLength(1);
    }
  });
  it("puts the seed back when the sowing is undone, and leaves entries logged by hand alone", async () => {
    const sb = world("seeds");
    await patch("p1", { status: "planted" });
    (sb._data.seed_sowings as any[]).push({ id: "by-hand", seed_id: LOT, planting_id: "p1", amount_used: 10, sown_on: "2026-12-21", notes: "resow of the gaps" });
    const json = await (await patch("p1", { status: "planned" })).json();
    expect((sb._data.seed_sowings as any[]).map((s) => s.id)).toEqual(["by-hand"]);
    expect(json.seedLog).toMatchObject({ amount_used: 10 });
  });

  it("does nothing for a planting with no lot, one bought in as plants, or a change that is not a sowing", async () => {
    const none = world("seeds", { seed_id: null });
    await patch("p1", { status: "planted" });
    expect(none._data.seed_sowings).toHaveLength(0);

    const plugs = world("seeds", { sow_date: null, transplant_date: "2027-01-10" });
    await patch("p1", { status: "growing" });
    expect(plugs._data.seed_sowings).toHaveLength(0);

    const moved = world("seeds");
    const json = await (await patch("p1", { harvest_end: "2027-02-08" })).json();
    expect(moved._data.seed_sowings).toHaveLength(0);
    expect(json).not.toHaveProperty("seedLog");
  });
});
