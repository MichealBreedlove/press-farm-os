import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { isIsoDate, plantingCategoryForItem } from "@/lib/planting-calendar/compute";
import { readStandardTasks } from "@/lib/planting-calendar/growing";
import { DEFAULT_FIELD_LAYOUT, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { MAX_PLANTING_BATCH } from "@/lib/planting-calendar/sanitize";
import { planPlantingTasks, type PlantingTaskInsert } from "@/lib/planting-calendar/tasks";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import type { TaskPerson } from "@/lib/tasks/people";
import { extendedHarvest, sowings, type Balance, type PlanningData } from "./plan";
import { fitRuns, successionData, traySpace, type DatedField } from "./succession";
import { rowLabels, splitProblem, splitStarts, validStarts } from "./starts";
import { WEEKS } from "./supply";

export type SowInput = {
  today: string; itemId: string; unit: string; method: "direct_seed" | "transplant" | "trays";
  size: "baby" | "full"; variety: string; first: string; weeks: number; days: number;
  duration: number; target: number; rate: number; capacity: number; indoorWeeks: number;
  estimates: boolean; trial: boolean; onlyRow?: string; startsPerSowing?: number;
};
export type SowState = {
  item: { id: string; name: string; category: string; unit_type: string | null;
    seasonal_months: number[] | null; standard_tasks: unknown;
    recurring_sow_active?: boolean; recurring_sow_interval_days?: number | null; recurring_sow_anchor_date?: string | null };
  recipes: { id: string; name: string; variety: string | null }[];
  layout: string | null;
  fields: DatedField[];
  fieldTasks?: { id: string; due_date: string; starts_on?: string }[];
  trayTasks: { id: string; microgreen_crop_id: string | null; due_date: string; starts_on?: string }[];
  batches: { id: string; crop_id: string; sow_date: string }[];
};

export type ScheduleReview = {
  revision: string; preview: boolean; people: TaskPerson[];
  crop: string; warning: string | null; plantings: number;
  jobs: { title: string; date: string; location: string; detail: string | null }[];
  runs: { sow: string; harvest: string; amount: number; starts?: number; transplant?: string; through?: string; rows?: string }[];
};
export class ScheduleProblem extends Error {}
const fail = (message: string): never => { throw new ScheduleProblem(message); };
function whole(value: number, low: number, high: number) {
  return Number.isInteger(value) && value >= low && value <= high;
}

/** Only manager choices cross the boundary. Never accept task bodies, farm
 * identifiers, calendar rows, due dates, space assignments or a preview flag. */
export function parseSowing(input: unknown, today: string): SowInput {
  const v = input as SowInput;
  if (!v || typeof v.itemId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.itemId) ||
      typeof v.unit !== "string" || !/^[a-z0-9_-]{1,24}$/.test(v.unit) ||
      !["trays", "direct_seed", "transplant"].includes(v.method) || !["baby", "full"].includes(v.size) ||
      typeof v.variety !== "string" || v.variety.length > 120 || /[\r\n]/.test(v.variety) ||
      typeof v.estimates !== "boolean" || typeof v.trial !== "boolean" ||
      (v.onlyRow !== undefined && (v.method === "trays" || typeof v.onlyRow !== "string" ||
        !/^Q([1-9]|1[0-9]|20) · Row ([1-9]|[1-5][0-9]|60)$/.test(v.onlyRow))) ||
      !whole(v.weeks, 1, WEEKS) || !whole(v.days, 1, 1095) || !whole(v.duration, 1, 730) ||
      !whole(v.capacity, 0, 99999) || !whole(v.indoorWeeks, 0, 52) ||
      !Number.isFinite(v.rate) || v.rate <= 0 || !Number.isFinite(v.target) || v.target <= 0 ||
      !isIsoDate(v.first) || v.first > addDays(today, 365)) {
    fail("Check the crop, pack size, dates, space and growing quantities.");
  }
  if (v.today !== today || addDays(v.first, -v.days) < today)
    fail("The sowing date has passed. Refresh and try a later harvest.");
  if (v.method === "transplant" && (!v.indoorWeeks || v.indoorWeeks * 7 >= v.days))
    fail("Allow time both in trays and in the ground before the first harvest.");
  if (v.startsPerSowing !== undefined && (v.method !== "transplant" || !validStarts(v.startsPerSowing)))
    fail("Use a whole number of starts from 1 to 1,000,000 for transplants only.");
  if (v.method !== "transplant" && v.indoorWeeks !== 0)
    fail("Enter indoor weeks only for a transplant.");
  const { itemId, unit, method, size, variety, first, weeks, days, duration, target, rate, capacity, indoorWeeks, estimates, trial } = v;
  return { today, itemId, unit, method, size, variety: variety.trim(), first, weeks, days, duration, target, rate,
    capacity, indoorWeeks, estimates, trial, ...(v.onlyRow && { onlyRow:v.onlyRow }),
    ...(v.startsPerSowing !== undefined && { startsPerSowing:v.startsPerSowing }) };
}

type TrayJob = {
  farm_id: string; type: "sow"; source: "manual"; status: "open"; priority: number;
  due_date: string; microgreen_crop_id: string; item_id: string; title: string;
  description: string; location_place: "greenhouse"; assigned_to: string; assignee_ids: string[];
};
type CalendarRow = PlantingRow & { farm_id: string; season: number; growing_location: "in_ground" };
type Context = { preview: boolean; farmId: string; actor: string; person: string; id: () => string; exampleSpace?: PlanningData["succession"] };

export function buildSchedule(v: SowInput, state: SowState, ctx: Context) {
  const { today, first, weeks, target, unit, days, duration, rate } = v;
  const { item, recipes, fields } = state;
  const trays = v.method === "trays";
  if (item.id !== v.itemId || !item.name.trim() ||
      !item.unit_type?.split(",").some(u => u.trim().toLowerCase() === unit))
    fail("The crop or pack size has changed. Check the catalog before scheduling.");
  if (trays !== (recipes.length > 0 || item.category === "micros_leaves"))
    fail("The growing method changed. Refresh the plan before proceeding.");
  const runs = sowings(first, unit, target, weeks, {
    method: trays ? "trays" : "row ft", days, rate, harvestDays: duration, note: "",
  });
  if (!runs.length || runs.some(r => !whole(r.amount, 1, 1000000)))
    fail("Check the amount and yield before scheduling.");
  const dates = new Set(runs.map(r => r.sow));
  const overlapsSowing = (task: { starts_on?: string; due_date: string }) =>
    runs.some(run => (task.starts_on ?? task.due_date) <= run.sow && run.sow <= task.due_date);
  const plantings: CalendarRow[] = [];
  const tasks: (PlantingTaskInsert | TrayJob)[] = [];
  const summary: ScheduleReview["runs"] = [];
  const warnings: string[] = [];
  if (item.seasonal_months?.length && runs.some(r => !item.seasonal_months!.includes(Number(r.harvest.slice(5, 7)))))
    warnings.push("A harvest falls outside the usual months. Verify field conditions.");
  if (trays) {
    if (recipes.length !== 1) fail("Choose a single active tray recipe in Microgreens before scheduling.");
    const recipe = recipes[0];
    if (traySpace(today, runs) > v.capacity) fail("There are too few additional tray spaces for these dates.");
    if (state.trayTasks.some(t => t.microgreen_crop_id === recipe.id && overlapsSowing(t)) ||
        state.batches.some(b => b.crop_id === recipe.id && dates.has(b.sow_date)))
      fail("A sow task or batch already covers this crop on one of these dates. Check Microgreens.");
    for (const r of runs) {
      summary.push(r);
      tasks.push({
        farm_id: ctx.farmId, type: "sow", source: "manual", status: "open", priority: 2,
        due_date: r.sow, microgreen_crop_id: recipe.id, item_id: item.id,
        title: "Sow " + recipe.name + (recipe.variety ? " · " + recipe.variety : ""),
        description: r.amount + (r.amount === 1 ? " tray" : " trays") + " for first cut " + r.harvest +
          ". Record the batch in Microgreens when sown.",
        location_place: "greenhouse", assigned_to: ctx.person, assignee_ids: [ctx.person],
      });
    }
  } else {
    const extension = extendedHarvest(first, weeks, duration);
    if (extension) warnings.push(extension);
    if (state.fieldTasks?.some(overlapsSowing))
      fail("A sow task already covers this crop on one of these dates. Check the task list.");
    // The recurring generator only creates the next 30 days of tasks. Check
    // its cadence beyond that window as well. An unanchored series starts
    // on each generator run until the first sowing is completed.
    const interval = item.recurring_sow_interval_days;
    const anchor = item.recurring_sow_anchor_date;
    if (item.recurring_sow_active && interval && interval > 0 &&
        (!anchor || runs.some(r => r.sow > anchor && daysBetween(anchor, r.sow) % interval === 0)))
      fail("This crop has a recurring sowing on these dates. Check its schedule in the catalog.");
    if (fields.some(p => p.item_id === item.id && p.sow_date && dates.has(p.sow_date)))
      fail("This crop is already scheduled on one of these dates. Review it in the planting calendar.");
    const layout = parseFieldLayout(state.layout);
    const space = ctx.preview && ctx.exampleSpace ? structuredClone(ctx.exampleSpace) :
      successionData(today, layout === DEFAULT_FIELD_LAYOUT ? { quadrants: {} } : layout, fields, [], new Set());
    const manual = !space.rows.length;
    if (manual || space.unresolved) {
      const why = manual ? "Add measured rows to the field layout" : "Resolve missing planting locations in the calendar";
      if (!ctx.preview) fail(why + " before scheduling. You can still download a draft.");
      warnings.push(why + " before live scheduling. These spaces are illustrative.");
      if (manual && v.capacity) space.rows.push({ label: "Example row", feet: v.capacity, holds: [] });
    }
    const fit = fitRuns(today, runs, duration, space, { onlyRow:v.onlyRow, wholeFeet:true, indoorWeeks:v.indoorWeeks });
    if (fit.some(r => r.left || !r.locations.length)) fail("The rows no longer have enough space. Try a smaller target or later harvest.");
    if (fit.reduce((n, r) => n + r.locations.length, 0) > MAX_PLANTING_BATCH)
      fail("Use fewer weeks or a smaller target to stay within the calendar batch limit.");
    const standardTasks = readStandardTasks(item.standard_tasks);
    for (const r of fit) {
      const counts = v.startsPerSowing === undefined ? undefined : splitStarts(v.startsPerSowing, r.locations);
      if (counts === null) fail(splitProblem);
      summary.push({ sow: r.sow, harvest: r.harvest, through: r.through, amount: r.amount,
        ...(v.indoorWeeks ? { transplant: r.fieldStart } : {}),
        ...(counts && { starts: v.startsPerSowing }), rows: rowLabels(r.locations, counts) });
      for (const [index, loc] of r.locations.entries()) {
        const pos = /^Q(\d+) · Row (\d+)$/.exec(loc.label);
        if (!pos && !(ctx.preview && manual)) fail("Check field row labels in the planting calendar.");
        const maturity = days - v.indoorWeeks * 7;
        if (maturity > 730) fail("Check days to maturity against the planting calendar.");
        const p: CalendarRow = {
          id: ctx.id(), farm_id: ctx.farmId, item_id: item.id, crop_name: item.name, variety: v.variety || null,
          category: plantingCategoryForItem(item.category), status: "planned", season: Number(r.sow.slice(0, 4)),
          planting_stock: "seeds", growing_location: "in_ground", sow_date: r.sow,
          transplant_date: v.indoorWeeks ? r.fieldStart : null,
          harvest_start: r.harvest, harvest_end: r.through, termination_date: r.through, harvest_size: v.size,
          days_to_maturity: maturity, quantity: counts?.[index] ?? loc.feet,
          quantity_unit: counts ? "plants" : "row_ft", bed_feet: loc.feet,
          location: pos ? null : "Example row", location_place: "farm",
          location_quadrant: pos ? Number(pos[1]) : null, location_rows: pos?.[2] ?? null,
          tasks_on: true, task_assignee_ids: [ctx.person],
          notes: "Manager-approved sowing plan · " + target + " " + unit + " per week · " +
            (v.estimates ? "includes estimates" : "confirmed demand view") + (v.trial ? " · trial supply" : ""),
        };
        plantings.push(p);
        tasks.push(...planPlantingTasks(p, [], { farmId: ctx.farmId, actorId: ctx.actor,
          today, nowIso: today + "T12:00:00Z", standardTasks }).inserts);
      }
    }
  }
  if (!tasks.length || tasks.length > 500) fail("Try a shorter schedule to limit the number of tasks.");
  const jobs = tasks.map(t => ({
    title: t.title, date: t.due_date, detail: t.description,
    location: t.location_place === "greenhouse" ? "Greenhouse" :
      t.source === "planting" && t.location_quadrant ? "Q" + t.location_quadrant + " · Row " + t.location_rows : "Example row",
  })).sort((a, b) => a.date.localeCompare(b.date));
  return { plantings, tasks, review: {
    jobs, runs: summary, plantings: plantings.length, crop: item.name, warning: warnings.join(" ") || null,
  }};
}

/** An isolated, fictional crew and field for the training page. This branch
 * has no access to the server, roster, credentials, RPC or persistence. */
export function rehearseSowing(input: unknown, row: Balance, data: PlanningData): ScheduleReview {
  const itemId = "00000000-0000-4000-8000-000000000001";
  const plan = parseSowing({ ...(input as SowInput), itemId }, data.today);
  const people: TaskPerson[] = [{ id: "owner", name: "Casey", role: "admin" }];
  if (plan.method !== "trays") people.push({ id: "hand", name: "Sam", role: "harvester" });
  const recipes = data.crops.filter(c => c.item_id === row.item.id && c.is_active)
    .map(c => ({ id: c.id, name: c.name, variety: c.variety ?? null }));
  const state: SowState = {
    item: { ...row.item, id: itemId, standard_tasks: [] }, recipes, layout: null, fields: [], trayTasks: [], batches: [],
  };
  let n = 0;
  const result = buildSchedule(plan, state, { farmId: "demo", actor: "owner", person: "owner",
    preview: true, exampleSpace: data.succession, id: () => "example-" + (++n) });
  return { ...result.review, revision: "example", preview: true, people };
}
