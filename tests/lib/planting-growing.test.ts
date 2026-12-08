import { describe, it, expect } from "vitest";
import {
  careContent,
  careDueDate,
  careTaskKey,
  careTaskSpanish,
  daysToMaturityFor,
  growingFromItem,
  growingGaps,
  planPlantingTasks,
  plantFamilyLabel,
  plantingFoundOnWalk,
  sanitizeGrowingInput,
  sanitizePlantingInput,
  sanitizeStandardTasks,
  tasksByPlanting,
} from "@/lib/planting-calendar";
import type { GrowingDefaults, PlantingRow, PlantingTask, PlantingTaskInfo, StandardTask } from "@/lib/planting-calendar";

const UNITS = ["lg", "sm", "ea", "lbs"];

const growing = (over: Partial<GrowingDefaults> = {}): GrowingDefaults => ({
  days_to_maturity: 28,
  days_to_maturity_baby: null,
  sow_method: "direct_seed",
  indoor_start_weeks: null,
  harvest_window_days: 14,
  yield_per_row_ft: 12,
  yield_unit: "ea",
  seeds_per_row_ft: 24,
  seeds_per_cell: null,
  plant_family: "brassica",
  standard_tasks: [],
  ...over,
});

const WEED: StandardTask = { id: "weed0001", title: "Weed", title_es: null, day: 14, from: "sow" };
const THIN: StandardTask = { id: "thin0001", title: "Thin to 2 inches", title_es: "Ralear a 5 cm", day: 10, from: "sow" };

const planting = (over: Partial<PlantingRow> = {}): PlantingRow => ({
  id: "p1",
  crop_name: "Radish",
  variety: null,
  category: "roots",
  item_id: "item-1",
  status: "planned",
  planting_stock: "seeds",
  sow_date: "2027-02-01",
  transplant_date: null,
  harvest_start: "2027-03-01",
  harvest_end: "2027-03-15",
  termination_date: null,
  days_to_maturity: 28,
  quantity: null,
  quantity_unit: null,
  bed_feet: 5,
  location: null,
  location_place: "farm",
  location_quadrant: 1,
  location_rows: "4-5",
  notes: null,
  tasks_on: true,
  task_assignee_ids: [],
  ...over,
});

const ctx = (jobs: StandardTask[], today = "2027-01-20") => ({
  farmId: "farm-1",
  nowIso: "2027-01-20T18:00:00.000Z",
  actorId: "micheal",
  today,
  standardTasks: jobs,
});

/** A care task as it sits in the table after the calendar made it. */
function careTask(p: PlantingRow, job: StandardTask, over: Partial<PlantingTask> = {}): PlantingTask {
  const insert = planPlantingTasks(p, [], ctx([job], "2027-01-01")).inserts.find((i) => i.planting_step === "care")!;
  return {
    id: `t-${job.id}`,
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

describe("standard jobs", () => {
  it("cleans a list: trims, drops jobs with no name, keeps ids, defaults to counting from the sowing", () => {
    const { tasks, error } = sanitizeStandardTasks([
      { id: "weed0001", title: "  Weed ", day: "14", from: "sow" },
      { title: "", day: 3 },
      { title: "Hill up", title_es: " Aporcar ", day: 30, from: "transplant" },
      "nonsense",
    ]);
    expect(error).toBeNull();
    expect(tasks).toEqual([
      { id: "weed0001", title: "Weed", title_es: null, day: 14, from: "sow" },
      { id: "job3", title: "Hill up", title_es: "Aporcar", day: 30, from: "transplant" },
    ]);
  });

  it("refuses a day that is not a whole number from 0 to 365, and more than eight jobs", () => {
    expect(sanitizeStandardTasks([{ title: "Weed", day: 400 }]).error).toMatch(/between 0 and 365/);
    expect(sanitizeStandardTasks([{ title: "Weed", day: 1.5 }]).error).toMatch(/Weed/);
    expect(sanitizeStandardTasks([{ title: "Weed", day: "soon" }]).error).not.toBeNull();
    expect(sanitizeStandardTasks(Array.from({ length: 9 }, (_, i) => ({ title: `Job ${i}`, day: i }))).error).toMatch(/At most 8/);
    expect(sanitizeStandardTasks("weed").error).toMatch(/list/);
    expect(sanitizeStandardTasks(null)).toEqual({ tasks: [], error: null });
  });

  it("never gives two jobs the same id", () => {
    const { tasks } = sanitizeStandardTasks([
      { id: "samesame", title: "Weed", day: 14 },
      { id: "samesame", title: "Thin", day: 10 },
    ]);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(2);
  });

  it("knows the Spanish for the common jobs only", () => {
    expect(careTaskSpanish("Weed")).toBe("Deshierbar");
    expect(careTaskSpanish(" hill up ")).toBe("Aporcar");
    expect(careTaskSpanish("Thin to 2 inches")).toBeNull();
  });

  it("dates a job from the sowing or from planting out, whichever the planting has", () => {
    const direct = { sow_date: "2027-02-01", transplant_date: null };
    const tray = { sow_date: "2027-02-01", transplant_date: "2027-03-01" };
    const plugs = { sow_date: null, transplant_date: "2027-03-01" };
    expect(careDueDate(direct, { day: 14, from: "sow" })).toBe("2027-02-15");
    expect(careDueDate(direct, { day: 14, from: "transplant" })).toBe("2027-02-15");
    expect(careDueDate(tray, { day: 14, from: "transplant" })).toBe("2027-03-15");
    expect(careDueDate(plugs, { day: 7, from: "sow" })).toBe("2027-03-08");
    expect(careDueDate({ sow_date: null, transplant_date: null }, { day: 7, from: "sow" })).toBeNull();
  });

  it("writes the job, the crop and where it is — the greenhouse while it is still in trays", () => {
    const tray = planting({ crop_name: "Broccoli", sow_date: "2027-02-01", transplant_date: "2027-03-01", location_quadrant: 2, location_rows: "1-2" });
    expect(careContent(tray, WEED, "2027-02-15")).toMatchObject({
      title: "Weed — Broccoli",
      title_es: "Deshierbar — Broccoli",
      type: "maintenance",
      location_place: "greenhouse",
      location_quadrant: null,
    });
    expect(careContent(tray, WEED, "2027-03-15")).toMatchObject({ location_place: "farm", location_quadrant: 2, location_rows: "1-2" });
    // A job with no Spanish on record and none in the dictionary shows the English.
    expect(careContent(tray, { ...THIN, title_es: null }, "2027-03-15").title_es).toBeNull();
    expect(careContent(tray, THIN, "2027-03-15").title_es).toBe("Ralear a 5 cm — Broccoli");
  });
});

describe("a planting's standard jobs on the task list", () => {
  it("adds one task per job, on its day, tied to the planting as a care task", () => {
    const plan = planPlantingTasks(planting(), [], ctx([WEED, THIN]));
    const care = plan.inserts.filter((i) => i.planting_step === "care");
    expect(care.map((i) => [i.title, i.due_date, i.generator_key, i.type, i.priority])).toEqual([
      ["Weed — Radish", "2027-02-15", careTaskKey("p1", "weed0001"), "maintenance", 3],
      ["Thin to 2 inches — Radish", "2027-02-11", careTaskKey("p1", "thin0001"), "maintenance", 3],
    ]);
    expect(care[0]!.source_ref).toMatchObject({ planting_id: "p1", step: "care", care: "weed0001" });
    // The planting's own steps are still there.
    expect(plan.inserts.filter((i) => i.planting_step !== "care").map((i) => i.planting_step)).toEqual(["sow", "pull"]);
  });

  it("adds nothing for a crop with no jobs, or a planting that keeps its tasks off", () => {
    expect(planPlantingTasks(planting(), [], ctx([])).inserts.every((i) => i.planting_step !== "care")).toBe(true);
    expect(planPlantingTasks(planting({ tasks_on: false }), [], ctx([WEED])).inserts).toEqual([]);
  });

  it("does not add a job whose day passed more than a week ago", () => {
    // Sown 2026-11-23: weeding fell on 12-07.
    const old = planting({ status: "planted", sow_date: "2026-11-23", harvest_start: "2026-12-21", harvest_end: "2027-01-20" });
    expect(planPlantingTasks(old, [], ctx([WEED], "2026-12-14")).inserts.some((i) => i.planting_step === "care")).toBe(true);
    expect(planPlantingTasks(old, [], ctx([WEED], "2026-12-15")).inserts.some((i) => i.planting_step === "care")).toBe(false);
  });

  it("moves the task when the planting's dates move", () => {
    const task = careTask(planting(), WEED);
    const moved = planting({ sow_date: "2027-02-08" });
    const change = planPlantingTasks(moved, [task], ctx([WEED])).changes.find((c) => c.id === task.id);
    expect(change?.patch).toMatchObject({ due_date: "2027-02-22" });
  });

  it("leaves a job that was finished or cancelled on the task list alone", () => {
    for (const status of ["completed", "cancelled"]) {
      const task = careTask(planting(), WEED, { status });
      const plan = planPlantingTasks(planting({ sow_date: "2027-02-08" }), [task], ctx([WEED]));
      expect(plan.changes.find((c) => c.id === task.id)).toBeUndefined();
      expect(plan.inserts.some((i) => i.planting_step === "care")).toBe(false);
    }
  });

  it("retires the open task when the crop loses the job, the planting is pulled out, or its tasks are turned off", () => {
    const task = careTask(planting(), WEED);
    const gone = planPlantingTasks(planting(), [task], ctx([])).changes.find((c) => c.id === task.id);
    expect(gone?.patch).toMatchObject({ status: "superseded", superseded_reason: "crop no longer has this job" });
    const pulled = planPlantingTasks(planting({ status: "terminated" }), [task], ctx([WEED])).changes.find((c) => c.id === task.id);
    expect(pulled?.patch).toMatchObject({ status: "superseded", superseded_reason: "planting pulled out" });
    const off = planPlantingTasks(planting({ tasks_on: false }), [task], ctx([WEED])).changes.find((c) => c.id === task.id);
    expect(off?.patch).toMatchObject({ status: "superseded" });
  });

  it("puts a retired job back when the planting takes its tasks again", () => {
    const task = careTask(planting(), WEED, { status: "superseded" });
    const back = planPlantingTasks(planting(), [task], ctx([WEED])).changes.find((c) => c.id === task.id);
    expect(back?.patch).toMatchObject({ status: "open", superseded_at: null });
  });

  it("keeps a title someone rewrote on the task list", () => {
    const task = careTask(planting(), WEED, { title: "Weed the radish rows by hand" });
    const change = planPlantingTasks(planting({ variety: "Easter Egg" }), [task], ctx([WEED])).changes.find((c) => c.id === task.id);
    expect(change?.patch.title).toBeUndefined();
    // The Spanish nobody touched follows the planting.
    expect(change?.patch.title_es).toBe("Deshierbar — Radish · Easter Egg");
  });

  it("lists a planting's tasks in the order they fall due", () => {
    const info = (step: PlantingTaskInfo["step"], due: string): PlantingTaskInfo => ({
      id: `${step}-${due}`,
      planting_id: "p1",
      step,
      title: step,
      due_date: due,
      status: "open",
      assignee_ids: [],
    });
    const sorted = tasksByPlanting([info("pull", "2027-03-15"), info("care", "2027-02-15"), info("sow", "2027-02-01"), info("care", "2027-02-01")]);
    expect(sorted.p1!.map((t) => `${t.step} ${t.due_date}`)).toEqual(["sow 2027-02-01", "care 2027-02-01", "care 2027-02-15", "pull 2027-03-15"]);
  });
});

describe("growing defaults", () => {
  it("reads a catalog row: numbers that arrive as text, zero and empty as not set", () => {
    expect(
      growingFromItem({
        days_to_maturity: 28,
        days_to_maturity_baby: 0,
        sow_method: "direct_seed",
        yield_per_row_ft: "0.5",
        seeds_per_row_ft: "",
        standard_tasks: [{ id: "weed0001", title: "Weed", day: 14 }],
      }),
    ).toEqual({
      days_to_maturity: 28,
      days_to_maturity_baby: null,
      sow_method: "direct_seed",
      indoor_start_weeks: null,
      harvest_window_days: null,
      yield_per_row_ft: 0.5,
      yield_unit: null,
      seeds_per_row_ft: null,
      seeds_per_cell: null,
      plant_family: null,
      standard_tasks: [{ id: "weed0001", title: "Weed", title_es: null, day: 14, from: "sow" }],
    });
  });

  it("gives the days to maturity for the size asked for, and nothing when the catalog does not say", () => {
    const g = growing({ days_to_maturity: 55, days_to_maturity_baby: 30 });
    expect(daysToMaturityFor(g, "full")).toBe(55);
    expect(daysToMaturityFor(g, null)).toBe(55);
    expect(daysToMaturityFor(g, "baby")).toBe(30);
    expect(daysToMaturityFor(growing({ days_to_maturity_baby: null }), "baby")).toBeNull();
  });

  it("lists what is missing, and flags a number that is there but looks wrong", () => {
    expect(growingGaps(growing())).toEqual([]);
    // Broccoli read 12 days in the catalog.
    const broccoli = growing({ days_to_maturity: 12, sow_method: "transplant", indoor_start_weeks: null, seeds_per_row_ft: null });
    expect(growingGaps(broccoli).map((g) => [g.field, g.doubtful])).toEqual([
      ["days_to_maturity", true],
      ["indoor_start_weeks", false],
      ["seeds_per_cell", false],
    ]);
    const empty = growing({ days_to_maturity: null, harvest_window_days: null, yield_per_row_ft: null, seeds_per_row_ft: null, plant_family: null });
    expect(growingGaps(empty).map((g) => g.field)).toEqual([
      "days_to_maturity",
      "harvest_window_days",
      "yield_per_row_ft",
      "seeds_per_row_ft",
      "plant_family",
    ]);
    expect(growingGaps(growing({ days_to_maturity: 30, days_to_maturity_baby: 40 }))[0]).toMatchObject({ field: "days_to_maturity_baby", doubtful: true });
  });

  it("names a plant family", () => {
    expect(plantFamilyLabel("brassica")).toBe("Brassicas");
    expect(plantFamilyLabel("umbel")).toBe("Carrot family");
    expect(plantFamilyLabel("nope")).toBeNull();
  });

  it("cleans only the growing fields that were sent", () => {
    expect(sanitizeGrowingInput({ name: "Radish" }, UNITS)).toEqual({ values: {}, error: null });
    const { values, error } = sanitizeGrowingInput(
      { days_to_maturity: "28", days_to_maturity_baby: null, harvest_window_days: 0, yield_per_row_ft: 0.5, yield_unit: "ea", plant_family: "brassica" },
      UNITS,
    );
    expect(error).toBeNull();
    expect(values).toEqual({
      days_to_maturity: 28,
      days_to_maturity_baby: null,
      harvest_window_days: null,
      yield_per_row_ft: 0.5,
      yield_unit: "ea",
      plant_family: "brassica",
    });
  });

  it("refuses numbers out of range, part days, an unknown unit or family, and a bad job", () => {
    expect(sanitizeGrowingInput({ days_to_maturity: 900 }, UNITS).error).toMatch(/Days to maturity/);
    expect(sanitizeGrowingInput({ days_to_maturity: 28.5 }, UNITS).error).toMatch(/whole number/);
    expect(sanitizeGrowingInput({ yield_per_row_ft: -1 }, UNITS).error).toMatch(/Yield/);
    expect(sanitizeGrowingInput({ yield_unit: "bushel" }, UNITS).error).toMatch(/unit/);
    expect(sanitizeGrowingInput({ plant_family: "roses" }, UNITS).error).toMatch(/family/);
    expect(sanitizeGrowingInput({ standard_tasks: [{ title: "Weed", day: -3 }] }, UNITS).error).toMatch(/Weed/);
    expect(sanitizeGrowingInput({ standard_tasks: [{ id: "weed0001", title: "Weed", day: 14 }] }, UNITS).values.standard_tasks).toHaveLength(1);
  });

  it("a planting keeps the size it was planned at", () => {
    expect(sanitizePlantingInput({ crop_name: "Kale", harvest_size: "baby" }).values.harvest_size).toBe("baby");
    expect(sanitizePlantingInput({ crop_name: "Kale", harvest_size: "huge" }).values.harvest_size).toBeNull();
    expect(sanitizePlantingInput({ crop_name: "Kale" }).values).not.toHaveProperty("harvest_size");
  });

  it("ground found on a walk is picked for as long as the catalog says", () => {
    const found = (harvestDays: number | null) =>
      plantingFoundOnWalk({
        cropName: "Fava",
        itemId: null,
        category: "other",
        sowDate: "2026-12-03",
        quadrant: 3,
        row: 1,
        feet: null,
        daysToMaturity: 50,
        harvestDays,
        today: "2026-12-07",
      });
    expect(found(null)).toMatchObject({ harvest_start: "2027-01-22", harvest_end: "2027-02-21" });
    expect(found(45)).toMatchObject({ harvest_start: "2027-01-22", harvest_end: "2027-03-08" });
  });
});
