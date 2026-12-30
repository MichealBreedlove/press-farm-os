import { describe, it, expect } from "vitest";
import {
  feetFromText,
  isLatestStep,
  planPlantingTasks,
  plantingFromSowTask,
  plantingTaskKey,
  readSnapshot,
  snapshotPlanting,
  statusBeforeStep,
  stepContent,
  stepForMilestone,
  tasksByPlanting,
  toPlantingRow,
  wantedSteps,
} from "@/lib/planting-calendar";
import type { PlantingRow, PlantingTask, PlantingTaskInfo } from "@/lib/planting-calendar";

const base: PlantingRow = {
  id: "p1",
  crop_name: "Broccoli",
  variety: "Belstar",
  category: "brassicas",
  item_id: "item-1",
  status: "planned",
  planting_stock: "transplants",
  sow_date: "2027-02-01",
  transplant_date: "2027-03-01",
  harvest_start: "2027-05-01",
  harvest_end: "2027-05-31",
  termination_date: null,
  days_to_maturity: 61,
  quantity: 2,
  quantity_unit: "rows",
  bed_feet: 20,
  location: null,
  location_place: "farm",
  location_quadrant: 2,
  location_rows: "1-2",
  notes: "Private: for the spring menu",
  tasks_on: true,
  task_assignee_ids: [],
};
const planting = (over: Partial<PlantingRow> = {}): PlantingRow => ({ ...base, ...over });
const ctx = { farmId: "farm-1", nowIso: "2027-01-10T18:00:00.000Z", actorId: "micheal" };

/** The task the calendar would have made for a step, as it sits in the table. */
function taskFor(p: PlantingRow, step: "sow" | "transplant" | "pull", over: Partial<PlantingTask> = {}): PlantingTask {
  const insert = planPlantingTasks(p, [], ctx).inserts.find((i) => i.planting_step === step)!;
  return {
    id: `t-${step}`,
    status: "open",
    source: insert.source,
    planting_id: insert.planting_id,
    planting_step: insert.planting_step,
    title: insert.title,
    title_es: insert.title_es,
    description: insert.description,
    description_es: insert.description_es,
    due_date: insert.due_date,
    item_id: insert.item_id,
    location_place: insert.location_place,
    location_quadrant: insert.location_quadrant,
    location_rows: insert.location_rows,
    assignee_ids: insert.assignee_ids,
    source_ref: insert.source_ref,
    ...over,
  };
}

describe("stepContent — what a step's task says", () => {
  it("sows a tray start in the greenhouse and transplants it to its rows, in both languages", () => {
    const sow = stepContent(planting(), "sow");
    expect(sow).toMatchObject({
      title: "Sow Broccoli · Belstar in trays",
      title_es: "Sembrar Broccoli · Belstar en bandejas",
      type: "sow",
      location_place: "greenhouse",
      location_quadrant: null,
      location_rows: null,
    });
    // Feet of row mean nothing while it is still in trays.
    expect(sow.description).toBe("How much: 2 rows.");

    const tp = stepContent(planting(), "transplant");
    expect(tp).toMatchObject({
      title: "Transplant Broccoli · Belstar",
      title_es: "Trasplantar Broccoli · Belstar",
      type: "transplant",
      location_place: "farm",
      location_quadrant: 2,
      location_rows: "1-2",
      description: "How much: 2 rows · 20 ft of each row.",
      description_es: "Cuánto: 2 hileras · 20 pies de cada hilera.",
    });
  });

  it("labels row feet as a field target on greenhouse tasks and keeps the transplant amount", () => {
    const p = planting({ quantity:12, quantity_unit:"row_ft", bed_feet:12, location_rows:"1" });
    expect(stepContent(p,"sow")).toMatchObject({
      location_place:"greenhouse",
      description:"Plan for 12 row feet at transplanting. Confirm the seedling count before sowing.",
      description_es:"El trasplante ocupará 12 pies de hilera. Confirma cuántas plántulas se necesitan antes de sembrar.",
    });
    expect(stepContent(p,"transplant").description).toBe("How much: 12 row feet.");
    expect(stepContent({...p, quantity:1},"sow").description).toContain("1 row foot at transplanting");
    expect(stepContent({...p, quantity_unit:"plants"},"sow")).toMatchObject({
      location_place:"greenhouse", location_rows:null,
      description:"How much: 12 plants. Transplant to Q2 · Row 1.",
      description_es:"Cuánto: 12 plantas. Destino del trasplante: Q2 · Hilera 1.",
    });
  });

  it("direct-sows where the planting is, and pulls out with no amount", () => {
    const radish = planting({ crop_name: "Radish", variety: null, planting_stock: "seeds", transplant_date: null, quantity: 5, quantity_unit: "row_ft", bed_feet: null });
    expect(stepContent(radish, "sow")).toMatchObject({
      title: "Sow Radish",
      title_es: "Sembrar Radish",
      location_place: "farm",
      location_quadrant: 2,
      description: "How much: 5 row feet.",
      description_es: "Cuánto: 5 pies de hilera.",
    });
    expect(stepContent(radish, "pull")).toMatchObject({
      title: "Pull out Radish",
      title_es: "Arrancar Radish",
      type: "terminate",
      description: null,
      description_es: null,
    });
  });

  it("plants bulbs and plugs instead of sowing them", () => {
    const garlic = planting({ crop_name: "Garlic", variety: null, planting_stock: "bulbs", transplant_date: null });
    expect(stepContent(garlic, "sow").title).toBe("Plant Garlic");
    expect(stepContent(garlic, "sow").title_es).toBe("Plantar Garlic");
  });

  it("puts ground outside the numbered rows in the rows box, where task cards print it as written", () => {
    const p = planting({ transplant_date: null, location_place: null, location_quadrant: null, location_rows: null, location: "Garlic field" });
    expect(stepContent(p, "sow")).toMatchObject({ location_place: "farm", location_quadrant: null, location_rows: "Garlic field" });
    const nowhere = planting({ transplant_date: null, location_place: null, location_quadrant: null, location_rows: null, location: null });
    expect(stepContent(nowhere, "sow")).toMatchObject({ location_place: null, location_rows: null });
  });

  it("never copies the planting's notes onto a task", () => {
    for (const step of ["sow", "transplant", "pull"] as const) {
      const c = stepContent(planting(), step);
      expect(`${c.title} ${c.description ?? ""} ${c.description_es ?? ""}`).not.toContain("Private");
    }
  });
});

describe("wantedSteps — what the task list should hold", () => {
  it("wants every dated step of a planned planting, the pull-out on the last harvest day when no pull date is set", () => {
    expect(wantedSteps(planting())).toEqual({
      sow: { state: "open", due: "2027-02-01" },
      transplant: { state: "open", due: "2027-03-01" },
      pull: { state: "open", due: "2027-05-31" },
    });
    expect(wantedSteps(planting({ termination_date: "2027-06-15" })).pull).toEqual({ state: "open", due: "2027-06-15" });
  });

  it("marks steps done as the planting's status moves on", () => {
    expect(wantedSteps(planting({ status: "planted" })).sow).toEqual({ state: "done" });
    const growing = wantedSteps(planting({ status: "growing" }));
    expect([growing.sow.state, growing.transplant.state, growing.pull.state]).toEqual(["done", "done", "open"]);
    expect(wantedSteps(planting({ status: "terminated" })).pull).toEqual({ state: "done" });
  });

  it("wants nothing with tasks off, for a cancelled planting, or for a step with no date", () => {
    const none = { sow: { state: "none" }, transplant: { state: "none" }, pull: { state: "none" } };
    expect(wantedSteps(planting({ tasks_on: false }))).toEqual(none);
    expect(wantedSteps(planting({ status: "cancelled" }))).toEqual(none);
    const direct = wantedSteps(planting({ transplant_date: null, harvest_end: null }));
    expect(direct.transplant).toEqual({ state: "none" });
    expect(direct.pull).toEqual({ state: "none" });
  });

  it("first harvest is not a task", () => {
    expect(stepForMilestone("harvest_start")).toBeNull();
    expect(stepForMilestone("pull")).toBe("pull");
  });
});

describe("planPlantingTasks", () => {
  it("adds one task per step for a new planting, keyed so it can never be added twice", () => {
    const plan = planPlantingTasks(planting({ task_assignee_ids: ["luis"] }), [], ctx);
    expect(plan.changes).toEqual([]);
    expect(plan.inserts.map((i) => [i.planting_step, i.due_date, i.generator_key, i.type])).toEqual([
      ["sow", "2027-02-01", "planting:p1:sow", "sow"],
      ["transplant", "2027-03-01", "planting:p1:transplant", "transplant"],
      ["pull", "2027-05-31", "planting:p1:pull", "terminate"],
    ]);
    expect(plan.inserts[0]).toMatchObject({
      farm_id: "farm-1",
      source: "planting",
      status: "open",
      planting_id: "p1",
      item_id: "item-1",
      assignee_ids: ["luis"],
      assigned_to: "luis",
    });
    expect(plantingTaskKey("p1", "sow")).toBe("planting:p1:sow");
  });

  it("leaves the people empty by default — an automated task falls to the farm owner", () => {
    const [first] = planPlantingTasks(planting(), [], ctx).inserts;
    expect(first).toMatchObject({ assignee_ids: [], assigned_to: null });
  });

  it("does nothing when the task list already matches", () => {
    const p = planting();
    const tasks = [taskFor(p, "sow"), taskFor(p, "transplant"), taskFor(p, "pull")];
    expect(planPlantingTasks(p, tasks, ctx)).toEqual({ inserts: [], changes: [] });
  });

  it("moves a task when its date moves on the calendar", () => {
    const p = planting();
    const tasks = [taskFor(p, "sow"), taskFor(p, "transplant"), taskFor(p, "pull")];
    const moved = planting({ sow_date: "2027-02-08", transplant_date: "2027-03-08", harvest_start: "2027-05-08", harvest_end: "2027-06-07" });
    const plan = planPlantingTasks(moved, tasks, ctx);
    expect(plan.inserts).toEqual([]);
    expect(plan.changes).toEqual([
      { id: "t-sow", patch: { due_date: "2027-02-08" } },
      { id: "t-transplant", patch: { due_date: "2027-03-08" } },
      { id: "t-pull", patch: { due_date: "2027-06-07" } },
    ]);
  });

  it("rewrites the text when the planting is renamed or moved — unless someone edited the task by hand", () => {
    const p = planting();
    const edited = taskFor(p, "transplant", { title: "Transplant the broccoli — bring the dibber" });
    const renamed = planting({ variety: "Marathon", location_rows: "3-4" });
    const plan = planPlantingTasks(renamed, [taskFor(p, "sow"), edited, taskFor(p, "pull")], ctx);
    const byId = Object.fromEntries(plan.changes.map((c) => [c.id, c.patch]));
    expect(byId["t-sow"]).toMatchObject({ title: "Sow Broccoli · Marathon in trays", title_es: "Sembrar Broccoli · Marathon en bandejas" });
    // The hand-written title stays; the Spanish and the place still follow the planting.
    expect(byId["t-transplant"]?.title).toBeUndefined();
    expect(byId["t-transplant"]).toMatchObject({ title_es: "Trasplantar Broccoli · Marathon", location_rows: "3-4" });
    expect(byId["t-pull"]).toMatchObject({ title: "Pull out Broccoli · Marathon", location_rows: "3-4" });
  });

  it("hands open tasks to the people picked on the planting, but keeps a hand-picked person", () => {
    const p = planting();
    const handPicked = taskFor(p, "transplant", { assignee_ids: ["peter"] });
    const plan = planPlantingTasks(planting({ task_assignee_ids: ["luis"] }), [taskFor(p, "sow"), handPicked], ctx);
    const byId = Object.fromEntries(plan.changes.map((c) => [c.id, c.patch]));
    expect(byId["t-sow"]).toMatchObject({ assignee_ids: ["luis"], assigned_to: "luis" });
    expect(byId["t-transplant"]).toBeUndefined();
  });

  it("finishes the open task when the step is marked done on the calendar", () => {
    const p = planting();
    const tasks = [taskFor(p, "sow"), taskFor(p, "transplant"), taskFor(p, "pull")];
    const plan = planPlantingTasks(planting({ status: "planted" }), tasks, ctx);
    expect(plan.changes).toEqual([
      { id: "t-sow", patch: { status: "completed", completed_at: ctx.nowIso, completed_by: "micheal", snoozed_until: null } },
    ]);
  });

  it("puts a finished task back on the list when the planting goes back to planned", () => {
    const p = planting();
    const done = taskFor(p, "sow", { status: "completed" });
    const plan = planPlantingTasks(p, [done, taskFor(p, "transplant"), taskFor(p, "pull")], ctx);
    expect(plan.changes).toEqual([
      {
        id: "t-sow",
        patch: { status: "open", completed_at: null, completed_by: null, completion_notes: null, superseded_at: null, superseded_reason: null },
      },
    ]);
  });

  it("never brings back a task that was cancelled on the task list, and never adds a second one", () => {
    const p = planting();
    const cancelled = taskFor(p, "pull", { status: "cancelled" });
    const plan = planPlantingTasks(planting({ harvest_end: "2027-06-20" }), [taskFor(p, "sow"), taskFor(p, "transplant"), cancelled], ctx);
    expect(plan.inserts).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it("retires its open tasks when tasks are turned off, a step loses its date, or the planting is cancelled", () => {
    const p = planting();
    const tasks = [taskFor(p, "sow"), taskFor(p, "transplant"), taskFor(p, "pull")];
    const off = planPlantingTasks(planting({ tasks_on: false }), tasks, ctx);
    expect(off.changes.map((c) => [c.id, c.patch.status, c.patch.superseded_reason])).toEqual([
      ["t-sow", "superseded", "planting keeps its tasks off the list"],
      ["t-transplant", "superseded", "planting keeps its tasks off the list"],
      ["t-pull", "superseded", "planting keeps its tasks off the list"],
    ]);
    const direct = planPlantingTasks(planting({ transplant_date: null }), tasks, ctx);
    expect(direct.changes.find((c) => c.id === "t-transplant")?.patch).toMatchObject({
      status: "superseded",
      superseded_reason: "planting no longer has this step",
    });
    const cancelled = planPlantingTasks(planting({ status: "cancelled" }), tasks, ctx);
    expect(cancelled.changes.every((c) => c.patch.superseded_reason === "planting cancelled")).toBe(true);
  });

  it("brings a retired task back, on the new date, when the step returns", () => {
    const p = planting();
    const retired = taskFor(p, "transplant", { status: "superseded" });
    const plan = planPlantingTasks(planting({ transplant_date: "2027-03-05" }), [taskFor(p, "sow"), retired, taskFor(p, "pull")], ctx);
    expect(plan.inserts).toEqual([]);
    expect(plan.changes).toEqual([
      {
        id: "t-transplant",
        patch: {
          due_date: "2027-03-05",
          status: "open",
          completed_at: null,
          completed_by: null,
          completion_notes: null,
          superseded_at: null,
          superseded_reason: null,
        },
      },
    ]);
  });

  it("leaves a finished recurring sow that became the planting exactly as it is", () => {
    const p = planting({ crop_name: "Radish", variety: null, planting_stock: "seeds", transplant_date: null, status: "planted" });
    const recurring: PlantingTask = {
      ...taskFor(planting({ ...p, status: "planned" }), "sow"),
      id: "rec-1",
      source: "recurring-item",
      status: "completed",
      title: "Sow Radish (recurring every 14d)",
      source_ref: { item_id: "item-1", interval_days: 14, made_planting: true },
    };
    // Even if the planting is set back to planned, a task from another source is not reopened or rewritten.
    expect(planPlantingTasks({ ...p, status: "planned" }, [recurring], ctx).changes.filter((c) => c.id === "rec-1")).toEqual([]);
    // And no second sow task is added beside it.
    expect(planPlantingTasks({ ...p, status: "planned" }, [recurring], ctx).inserts.map((i) => i.planting_step)).toEqual(["pull"]);
  });

  it("only looks at the planting's own tasks", () => {
    const p = planting();
    const other = taskFor(planting({ id: "p2" }), "sow", { id: "other" });
    const plan = planPlantingTasks(p, [other], ctx);
    expect(plan.inserts).toHaveLength(3);
    expect(plan.changes).toEqual([]);
  });
});

describe("undo — putting a planting back", () => {
  it("keeps what the planting looked like before a step, and reads it back", () => {
    const before = snapshotPlanting(planting());
    expect(before).toEqual({
      sow_date: "2027-02-01",
      transplant_date: "2027-03-01",
      harvest_start: "2027-05-01",
      harvest_end: "2027-05-31",
      termination_date: null,
      status: "planned",
    });
    expect(readSnapshot({ before })).toEqual(before);
    expect(readSnapshot({})).toBeNull();
    expect(readSnapshot({ before: { sow_date: "tomorrow" } })).toBeNull();
    expect(readSnapshot({ before: { status: "exploded" } })).toBeNull();
  });

  it("only rolls back while that step is the latest thing on record", () => {
    expect(isLatestStep(planting({ status: "planted" }), "sow")).toBe(true);
    expect(isLatestStep(planting({ status: "growing" }), "sow")).toBe(false);
    expect(isLatestStep(planting({ status: "growing" }), "transplant")).toBe(true);
    expect(isLatestStep(planting({ status: "terminated" }), "pull")).toBe(true);
  });

  it("works out the earlier status when no snapshot was kept", () => {
    expect(statusBeforeStep(planting(), "sow")).toBe("planned");
    expect(statusBeforeStep(planting(), "transplant")).toBe("planted");
    expect(statusBeforeStep(planting({ sow_date: null }), "transplant")).toBe("planned");
    expect(statusBeforeStep(planting(), "pull")).toBe("harvesting");
    expect(statusBeforeStep(planting({ harvest_start: null }), "pull")).toBe("growing");
    expect(statusBeforeStep(planting({ harvest_start: null, transplant_date: null }), "pull")).toBe("planted");
  });
});

describe("a recurring sowing that was done", () => {
  it("reads feet of row out of the task's detail", () => {
    expect(feetFromText("Where: Quadrant 1, rows 4-5. How much: 5 feet of row.")).toBe(5);
    expect(feetFromText("12.5 ft")).toBe(12.5);
    expect(feetFromText("one seed every 1/2 inch")).toBeNull();
    expect(feetFromText(null)).toBeNull();
  });

  it("becomes a direct-seeded planting where the task said, picking until the next sowing takes over", () => {
    const body = plantingFromSowTask(
      {
        description: "Where: Quadrant 1, rows 4-5. How: Direct seed. How much: 5 feet of row.",
        item_id: "radish",
        location_place: "farm",
        location_quadrant: 1,
        location_rows: "4-5",
        source_ref: { item_id: "radish", interval_days: 14 },
      },
      { id: "radish", name: "Radish", category: "fruit_veg", days_to_maturity: 28 },
      "2026-12-07",
      "roots",
    );
    expect(body).toMatchObject({
      crop_name: "Radish",
      item_id: "radish",
      category: "roots",
      sow_date: "2026-12-07",
      transplant_date: null,
      harvest_start: "2027-01-04",
      harvest_end: "2027-01-18",
      status: "planted",
      location_quadrant: 1,
      location_rows: "4-5",
      bed_feet: 5,
      // The recurring task was the sowing — the planting adds nothing more to the task list.
      tasks_on: false,
    });
  });

  it("gives a crop the catalog starts in trays a transplant date, no row yet, and its next steps on the task list", () => {
    const body = plantingFromSowTask(
      { description: "How much: 2 trays.", item_id: "x", location_place: "greenhouse", location_quadrant: null, location_rows: null, source_ref: { interval_days: 21 } },
      { id: "x", name: "Salanova", category: "herbs_leaves", days_to_maturity: 45, sow_method: "transplant", indoor_start_weeks: 4 },
      "2026-12-07",
      "leaf",
    );
    expect(body).toMatchObject({
      planting_stock: "transplants",
      sow_date: "2026-12-07",
      transplant_date: "2027-01-04",
      harvest_start: "2027-02-18",
      harvest_end: "2027-03-11",
      location_place: null,
      location_quadrant: null,
      tasks_on: true,
    });
  });

  it("promises no harvest when the catalog has no days to maturity", () => {
    const body = plantingFromSowTask(
      { description: null, item_id: "x", location_place: null, location_quadrant: null, location_rows: null, source_ref: {} },
      { id: "x", name: "Mystery Green", category: "herbs_leaves", days_to_maturity: null },
      "2026-12-07",
      "herbs",
    );
    expect(body).toMatchObject({ harvest_start: null, harvest_end: null, bed_feet: null, location_place: "farm" });
  });
});

describe("toPlantingRow", () => {
  it("carries feet per row and the task settings from the database row", () => {
    const row = toPlantingRow({
      id: "p9",
      crop_name: "Radish",
      variety: null,
      category: "roots",
      item_id: null,
      status: "planned",
      planting_stock: "seeds",
      sow_date: "2027-01-04",
      transplant_date: null,
      harvest_start: null,
      harvest_end: null,
      termination_date: null,
      days_to_maturity: 28,
      quantity: null,
      quantity_unit: null,
      location: null,
      notes: null,
      bed_feet: 5,
      location_place: "farm",
      location_quadrant: 1,
      location_rows: "4-5",
      tasks_on: true,
      task_assignee_ids: ["luis"],
    });
    expect(row).toMatchObject({ bed_feet: 5, location_quadrant: 1, tasks_on: true, task_assignee_ids: ["luis"] });
  });

  it("reads a row from before the newer columns existed", () => {
    const row = toPlantingRow({
      id: "p9",
      crop_name: "Radish",
      variety: null,
      category: null,
      item_id: null,
      status: null,
      planting_stock: null,
      sow_date: null,
      transplant_date: null,
      harvest_start: null,
      harvest_end: null,
      termination_date: null,
      days_to_maturity: null,
      quantity: null,
      quantity_unit: null,
      location: null,
      notes: null,
    });
    expect(row).toMatchObject({ bed_feet: null, location_place: null, tasks_on: false, task_assignee_ids: [] });
  });
});

describe("tasksByPlanting", () => {
  it("groups by planting, steps in the order they happen", () => {
    const info = (planting_id: string, step: PlantingTaskInfo["step"], due_date: string): PlantingTaskInfo => ({
      id: `${planting_id}-${step}`,
      planting_id,
      step,
      title: step,
      due_date,
      status: "open",
      assignee_ids: [],
    });
    const out = tasksByPlanting([info("a", "pull", "2027-05-31"), info("b", "sow", "2027-01-01"), info("a", "sow", "2027-02-01"), info("a", "transplant", "2027-03-01")]);
    expect(out.a?.map((t) => t.step)).toEqual(["sow", "transplant", "pull"]);
    expect(out.b).toHaveLength(1);
  });
});
