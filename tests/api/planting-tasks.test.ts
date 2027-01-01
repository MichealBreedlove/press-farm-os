import { describe, it, expect, vi } from "vitest";
import { makeSupabaseMock } from "../helpers/supabase-mock";
import { addDaysISO, todayPacific } from "@/lib/utils";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const { createAdminClient } = await import("@/lib/supabase/admin");
const { createClient } = await import("@/lib/supabase/server");
const { POST } = await import("@/app/api/plantings/route");
const { PATCH, DELETE } = await import("@/app/api/plantings/[id]/route");
const { POST: COMPLETE } = await import("@/app/api/tasks/[id]/complete/route");
const { POST: REOPEN } = await import("@/app/api/tasks/[id]/reopen/route");

const today = todayPacific();
const RADISH = "33333333-3333-4333-8333-333333333333";

function seed(extra: Record<string, unknown[]> = {}) {
  const sb = makeSupabaseMock({
    profiles: [
      { id: "test-admin", role: "admin", full_name: "Micheal", is_active: true },
      { id: "luis", role: "harvester", full_name: "Luis", is_active: true },
    ],
    farms: [{ id: "farm-1" }],
    plantings: [],
    farm_tasks: [],
    items: [{ id: RADISH, name: "Radish", category: "fruit_veg", days_to_maturity: 28 }],
    ...extra,
  });
  (createAdminClient as any).mockReturnValue(sb);
  (createClient as any).mockResolvedValue(sb);
  return sb;
}

const post = (body: unknown) => POST(new Request("http://test/api/plantings", { method: "POST", body: JSON.stringify(body) }));
const patch = (id: string, body: unknown) =>
  PATCH(new Request(`http://test/api/plantings/${id}`, { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const del = (id: string) => DELETE(new Request(`http://test/api/plantings/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });
const complete = (id: string) =>
  COMPLETE(new Request(`http://test/api/tasks/${id}/complete`, { method: "POST" }), { params: Promise.resolve({ id }) });
const reopen = (id: string) =>
  REOPEN(new Request(`http://test/api/tasks/${id}/reopen`, { method: "POST" }), { params: Promise.resolve({ id }) });

const broccoli = {
  crop_name: "Broccoli",
  planting_stock: "transplants",
  sow_date: addDaysISO(today, 5),
  transplant_date: addDaysISO(today, 33),
  harvest_start: addDaysISO(today, 93),
  harvest_end: addDaysISO(today, 123),
  location_place: "farm",
  location_quadrant: 2,
  location_rows: "1-2",
};

const tasksOf = (sb: ReturnType<typeof seed>, plantingId: string) =>
  (sb._data.farm_tasks as any[]).filter((t) => t.planting_id === plantingId).sort((a, b) => a.due_date.localeCompare(b.due_date));

describe("a planting puts its steps on the task list", () => {
  it("adds sow, transplant and pull-out when it is saved with tasks on", async () => {
    const sb = seed();
    const res = await post({ ...broccoli, tasks_on: true });
    expect(res.status).toBe(200);
    const json = await res.json();
    const id = json.data[0].id;
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.title, t.due_date, t.status, t.source, t.location_place])).toEqual([
      ["sow", "Sow Broccoli in trays", broccoli.sow_date, "open", "planting", "greenhouse"],
      ["transplant", "Transplant Broccoli", broccoli.transplant_date, "open", "planting", "farm"],
      ["pull", "Pull out Broccoli", broccoli.harvest_end, "open", "planting", "farm"],
    ]);
    expect(json.tasks.map((t: any) => t.step)).toEqual(["sow", "transplant", "pull"]);
    expect(json.tasksError).toBeNull();
  });

  it("adds nothing when tasks are off — the default for a row that did not come from the form", async () => {
    const sb = seed();
    await post(broccoli);
    expect(sb._data.farm_tasks).toHaveLength(0);
  });

  it("gives each sowing of a succession its own tasks", async () => {
    const sb = seed();
    const res = await post({ crop_name: "Radish", sow_date: addDaysISO(today, 3), harvest_start: addDaysISO(today, 31), harvest_end: addDaysISO(today, 45), tasks_on: true, repeat: { everyDays: 14, count: 3 } });
    expect((await res.json()).data).toHaveLength(3);
    expect((sb._data.farm_tasks as any[]).filter((t) => t.planting_step === "sow").map((t) => t.due_date)).toEqual([
      addDaysISO(today, 3),
      addDaysISO(today, 17),
      addDaysISO(today, 31),
    ]);
  });

  it("hands the tasks to the people picked, and refuses someone who is not on the list", async () => {
    const sb = seed();
    const ok = await post({ ...broccoli, tasks_on: true, task_assignee_ids: ["11111111-1111-4111-8111-111111111111"] });
    expect(ok.status).toBe(400);
    expect(sb._data.plantings).toHaveLength(0);

    const luis = "22222222-2222-4222-8222-222222222222";
    const sb2 = seed({ profiles: [{ id: "test-admin", role: "admin", is_active: true }, { id: luis, role: "harvester", full_name: "Luis", is_active: true }] });
    const res = await post({ ...broccoli, tasks_on: true, task_assignee_ids: [luis] });
    expect(res.status).toBe(200);
    expect((sb2._data.farm_tasks as any[]).every((t) => t.assignee_ids[0] === luis && t.assigned_to === luis)).toBe(true);
  });

  it("moves the tasks when the dates move, finishes one when its step is marked done, and retires them on delete", async () => {
    const sb = seed();
    const id = (await (await post({ ...broccoli, tasks_on: true })).json()).data[0].id;

    await patch(id, { sow_date: addDaysISO(today, 7), transplant_date: addDaysISO(today, 35) });
    expect(tasksOf(sb, id).map((t) => t.due_date)).toEqual([addDaysISO(today, 7), addDaysISO(today, 35), broccoli.harvest_end]);

    const res = await patch(id, { status: "planted" });
    const sow = tasksOf(sb, id).find((t) => t.planting_step === "sow");
    expect(sow).toMatchObject({ status: "completed", completed_by: "test-admin" });
    expect((await res.json()).tasks.find((t: any) => t.step === "sow").status).toBe("completed");

    expect((await del(id)).status).toBe(200);
    expect(sb._data.plantings).toHaveLength(0);
    expect((sb._data.farm_tasks as any[]).map((t) => t.status).sort()).toEqual(["completed", "superseded", "superseded"]);
  });

  it("takes its tasks off the list when tasks are turned off, and puts them back when turned on again", async () => {
    const sb = seed();
    const id = (await (await post({ ...broccoli, tasks_on: true })).json()).data[0].id;
    const off = await patch(id, { tasks_on: false });
    expect(tasksOf(sb, id).every((t) => t.status === "superseded")).toBe(true);
    expect((await off.json()).tasks).toEqual([]);
    await patch(id, { tasks_on: true });
    expect(tasksOf(sb, id).every((t) => t.status === "open")).toBe(true);
    expect(sb._data.farm_tasks).toHaveLength(3);
  });
});

describe("finishing a planting's task records it on the planting", () => {
  it("sets the real sow date, moves every later date and task by the slip, and can be undone", async () => {
    const sb = seed();
    const id = (await (await post({ ...broccoli, tasks_on: true })).json()).data[0].id;
    const sow = tasksOf(sb, id).find((t) => t.planting_step === "sow");

    // Planned for five days from now, done today: everything after it comes five days sooner.
    expect((await complete(sow.id)).status).toBe(200);
    expect(sb._data.plantings[0]).toMatchObject({
      status: "planted",
      sow_date: today,
      transplant_date: addDaysISO(today, 28),
      harvest_start: addDaysISO(today, 88),
      harvest_end: addDaysISO(today, 118),
    });
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.due_date, t.status])).toEqual([
      ["sow", broccoli.sow_date, "completed"],
      ["transplant", addDaysISO(today, 28), "open"],
      ["pull", addDaysISO(today, 118), "open"],
    ]);

    // "Oops, wrong one": the planting goes back to exactly how it was.
    const undone = await reopen(sow.id);
    expect((await undone.json()).task.status).toBe("open");
    expect(sb._data.plantings[0]).toMatchObject({
      status: "planned",
      sow_date: broccoli.sow_date,
      transplant_date: broccoli.transplant_date,
      harvest_start: broccoli.harvest_start,
      harvest_end: broccoli.harvest_end,
    });
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.due_date, t.status])).toEqual([
      ["sow", broccoli.sow_date, "open"],
      ["transplant", broccoli.transplant_date, "open"],
      ["pull", broccoli.harvest_end, "open"],
    ]);
  });

  it("keeps an earlier step done once a later one is on record — the undo does not stick", async () => {
    const sb = seed();
    const id = (await (await post({ ...broccoli, tasks_on: true })).json()).data[0].id;
    const [sow, transplant] = tasksOf(sb, id);
    await complete(sow.id);
    await complete(transplant.id);
    expect(sb._data.plantings[0].status).toBe("growing");

    const res = await reopen(sow.id);
    expect((await res.json()).task.status).toBe("completed");
    expect(sb._data.plantings[0].status).toBe("growing");
  });

  it("finishing the transplant first also closes the sowing it implies", async () => {
    const sb = seed();
    const id = (await (await post({ ...broccoli, tasks_on: true })).json()).data[0].id;
    const transplant = tasksOf(sb, id).find((t) => t.planting_step === "transplant");
    await complete(transplant.id);
    expect(sb._data.plantings[0]).toMatchObject({ status: "growing", transplant_date: today });
    expect(tasksOf(sb, id).filter((t) => t.status === "completed").map((t) => t.planting_step).sort()).toEqual(["sow", "transplant"]);
  });
});

describe("a finished recurring sow becomes a planting", () => {
  const recurringTask = (over: Record<string, unknown> = {}) => ({
    id: "rec-1",
    farm_id: "farm-1",
    title: "Sow Radish (recurring every 14d)",
    description: "Where: Quadrant 1, rows 4-5. How: Direct seed one seed every 1/2 inch. How much: 5 feet of row.",
    type: "sow",
    source: "recurring-item",
    source_ref: { item_id: RADISH, interval_days: 14 },
    status: "open",
    due_date: today,
    item_id: RADISH,
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4-5",
    planting_id: null,
    planting_step: null,
    microgreen_crop_id: null,
    microgreen_batch_id: null,
    stage_group_id: null,
    stage_index: null,
    ...over,
  });

  it("puts the sowing on the calendar where the task said, with a harvest window, and adds no extra tasks", async () => {
    const sb = seed({ farm_tasks: [recurringTask()] });
    expect((await complete("rec-1")).status).toBe(200);
    expect(sb._data.plantings).toHaveLength(1);
    const planting = sb._data.plantings[0];
    expect(planting).toMatchObject({
      farm_id: "farm-1",
      crop_name: "Radish",
      item_id: RADISH,
      status: "planted",
      sow_date: today,
      harvest_start: addDaysISO(today, 28),
      harvest_end: addDaysISO(today, 42),
      location_quadrant: 1,
      location_rows: "4-5",
      bed_feet: 5,
      tasks_on: false,
    });
    expect(sb._data.farm_tasks).toHaveLength(1);
    expect(sb._data.farm_tasks[0]).toMatchObject({ status: "completed", planting_id: planting.id, planting_step: "sow" });
    expect(sb._data.farm_tasks[0].source_ref).toMatchObject({ item_id: RADISH, made_planting: true });
  });

  it("is taken back off the calendar when the finish is undone", async () => {
    const sb = seed({ farm_tasks: [recurringTask()] });
    await complete("rec-1");
    await reopen("rec-1");
    expect(sb._data.plantings).toHaveLength(0);
    expect(sb._data.farm_tasks[0]).toMatchObject({ status: "open", planting_id: null, planting_step: null });
    expect(sb._data.farm_tasks[0].source_ref).toEqual({ item_id: RADISH, interval_days: 14 });
  });

  it("ties itself to the same sowing already on the calendar instead of making a second one", async () => {
    const sb = seed({
      farm_tasks: [recurringTask()],
      plantings: [
        {
          id: "p-radish",
          farm_id: "farm-1",
          crop_name: "Radish",
          item_id: RADISH,
          status: "planned",
          planting_stock: "seeds",
          sow_date: addDaysISO(today, 1),
          transplant_date: null,
          harvest_start: addDaysISO(today, 29),
          harvest_end: addDaysISO(today, 43),
          termination_date: null,
          tasks_on: false,
          task_assignee_ids: [],
        },
      ],
    });
    await complete("rec-1");
    expect(sb._data.plantings).toHaveLength(1);
    expect(sb._data.plantings[0]).toMatchObject({ id: "p-radish", status: "planted", sow_date: today, harvest_start: addDaysISO(today, 28) });
    expect(sb._data.farm_tasks[0]).toMatchObject({ planting_id: "p-radish", planting_step: "sow" });

    // Undo: the hand-made planting stays, back as it was planned, and the task lets go of it.
    await reopen("rec-1");
    expect(sb._data.plantings[0]).toMatchObject({ id: "p-radish", status: "planned", sow_date: addDaysISO(today, 1) });
    expect(sb._data.farm_tasks[0]).toMatchObject({ status: "open", planting_id: null });
  });

  it("keeps a task-created planting after a manual harvest and retains completion", async () => {
    const sb = seed({ farm_tasks: [recurringTask()] });
    await complete("rec-1");
    const id = sb._data.plantings[0].id;
    sb._data.planting_harvests = [{ id: "measured", planting_id: id, quantity: 3 }];
    expect((await reopen("rec-1")).status).toBe(409);
    expect((await del(id)).status).toBe(409);
    expect(sb._data.plantings[0].id).toBe(id);
    expect(sb._data.farm_tasks[0].status).toBe("completed");
    expect(sb._data.planting_harvests[0].quantity).toBe(3);
  });

  it("undo only unlinks a pre-existing planting that was already planted", async () => {
    const sb = seed({
      farm_tasks: [recurringTask()],
      plantings: [{ id: "grown", farm_id: "farm-1", item_id: RADISH, crop_name: "Radish", status: "planted",
        sow_date: today, harvest_start: addDaysISO(today, 28), harvest_end: addDaysISO(today, 42), tasks_on: false }],
      seed_sowings: [{ id: "used", planting_id: "grown", amount_used: 7, notes: "Logged from the Planting Calendar." }],
    });
    await complete("rec-1");
    expect(sb._data.farm_tasks[0].planting_id).toBe("grown");
    expect((await reopen("rec-1")).status).toBe(200);
    expect(sb._data.farm_tasks[0].planting_id).toBeNull();
    expect(sb._data.plantings[0].status).toBe("planted");
    expect(sb._data.seed_sowings).toHaveLength(1);
  });

  it("leaves other finished tasks alone", async () => {
    const sb = seed({ farm_tasks: [recurringTask({ id: "manual-1", source: "manual", title: "Sow the radishes" })] });
    await complete("manual-1");
    expect(sb._data.plantings).toHaveLength(0);
  });
});

describe("the crop's standard jobs (build 4)", () => {
  const WEED = { id: "weed0001", title: "Weed", title_es: null, day: 14, from: "sow" };
  const radishWithJobs = { id: RADISH, name: "Radish", category: "fruit_veg", unit_type: "ea", days_to_maturity: 28, standard_tasks: [WEED] };
  const radish = {
    crop_name: "Radish",
    item_id: RADISH,
    sow_date: addDaysISO(today, 3),
    harvest_start: addDaysISO(today, 31),
    harvest_end: addDaysISO(today, 45),
    location_place: "farm",
    location_quadrant: 1,
    location_rows: "4",
    tasks_on: true,
  };

  it("a planting of the crop gets one task per job, and finishing it leaves the planting as it was", async () => {
    const sb = seed({ items: [radishWithJobs] });
    const json = await (await post(radish)).json();
    const id = json.data[0].id;
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.title, t.due_date])).toEqual([
      ["sow", "Sow Radish", radish.sow_date],
      ["care", "Weed — Radish", addDaysISO(today, 17)],
      ["pull", "Pull out Radish", radish.harvest_end],
    ]);
    expect(json.tasks.map((t: any) => t.step)).toEqual(["sow", "care", "pull"]);

    const care = tasksOf(sb, id).find((t) => t.planting_step === "care");
    const before = { ...(sb._data.plantings as any[])[0] };
    expect((await complete(care.id)).status).toBe(200);
    expect((sb._data.plantings as any[])[0]).toEqual(before);
    // The sowing is still to do; the weeding stays finished.
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.status])).toEqual([
      ["sow", "open"],
      ["care", "completed"],
      ["pull", "open"],
    ]);
  });

  it("changing the crop's jobs on the catalog item reaches its plantings", async () => {
    const { PATCH: PATCH_ITEM } = await import("@/app/api/items/[itemId]/route");
    const patchItem = (body: unknown) =>
      PATCH_ITEM(new Request(`http://test/api/items/${RADISH}`, { method: "PATCH", body: JSON.stringify(body) }), {
        params: Promise.resolve({ itemId: RADISH }),
      });
    const sb = seed({ items: [{ ...radishWithJobs, standard_tasks: [] }] });
    const id = (await (await post(radish)).json()).data[0].id;
    expect(tasksOf(sb, id).map((t) => t.planting_step)).toEqual(["sow", "pull"]);

    expect((await patchItem({ standard_tasks: [WEED] })).status).toBe(200);
    expect(tasksOf(sb, id).map((t) => [t.planting_step, t.status])).toEqual([
      ["sow", "open"],
      ["care", "open"],
      ["pull", "open"],
    ]);

    expect((await patchItem({ standard_tasks: [] })).status).toBe(200);
    expect(tasksOf(sb, id).find((t) => t.planting_step === "care")).toMatchObject({ status: "superseded" });

    // A bad number is refused and nothing is written.
    const bad = await patchItem({ days_to_maturity: 28.5 });
    expect(bad.status).toBe(400);
    expect((sb._data.items as any[])[0].days_to_maturity).toBe(28);
  });
});
