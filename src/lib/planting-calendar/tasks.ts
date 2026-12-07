/**
 * Planting calendar — a planting's steps on the task list (build 1).
 *
 * A planting with `tasks_on` keeps one task per step — sow, transplant, pull
 * out — on `farm_tasks`, tied to it by `planting_id` + `planting_step`. The
 * planting is the record: its dates set each task's due date, its status says
 * which steps are done. This file decides, for one planting and the tasks it
 * already has, what to add and what to change. Pure; the database work is in
 * ./server.ts. Tested in tests/lib/planting-tasks.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { MILESTONE_STATUS, STATUS_RANK, hasTrayStage, isIsoDate, plantingEvents, plantingLabel } from "./compute";
import { feetPerRow, feetText } from "./layout";
import { amountLabel } from "./view";
import type { MilestoneKind, PlantingRow, PlantingStatus } from "./types";

export const PLANTING_STEPS = ["sow", "transplant", "pull"] as const;
export type PlantingStep = (typeof PLANTING_STEPS)[number];

export function isPlantingStep(value: unknown): value is PlantingStep {
  return typeof value === "string" && (PLANTING_STEPS as readonly string[]).includes(value);
}

/** The task step a calendar milestone belongs to. First harvest is not a task — the pick list comes from orders. */
export function stepForMilestone(kind: MilestoneKind): PlantingStep | null {
  return kind === "harvest_start" ? null : kind;
}

/** The slice of a `farm_tasks` row the planner reads. */
export interface PlantingTask {
  id: string;
  status: string;
  source: string;
  planting_id: string | null;
  planting_step: string | null;
  title: string;
  title_es: string | null;
  description: string | null;
  description_es: string | null;
  due_date: string;
  item_id: string | null;
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
  assignee_ids: string[] | null;
  source_ref: unknown;
}

/** A planting's task as the calendar shows it. */
export interface PlantingTaskInfo {
  id: string;
  planting_id: string;
  step: PlantingStep;
  title: string;
  due_date: string;
  status: string;
  assignee_ids: string[];
}

/** Group task rows by planting, steps in sow → transplant → pull-out order. */
export function tasksByPlanting(tasks: PlantingTaskInfo[]): Record<string, PlantingTaskInfo[]> {
  const out: Record<string, PlantingTaskInfo[]> = {};
  for (const t of tasks) (out[t.planting_id] ??= []).push(t);
  for (const list of Object.values(out)) {
    list.sort((a, b) => PLANTING_STEPS.indexOf(a.step) - PLANTING_STEPS.indexOf(b.step) || a.due_date.localeCompare(b.due_date));
  }
  return out;
}

/** What the calendar writes on a step's task. */
export interface StepContent {
  title: string;
  title_es: string;
  description: string | null;
  description_es: string | null;
  type: "sow" | "transplant" | "terminate";
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
}

const UNIT_ES: Record<string, [one: string, many: string]> = {
  rows: ["hilera", "hileras"],
  row_ft: ["pie de hilera", "pies de hilera"],
  plants: ["planta", "plantas"],
  trays: ["bandeja", "bandejas"],
  containers: ["maceta", "macetas"],
  beds: ["cama", "camas"],
  sq_ft: ["pie cuadrado", "pies cuadrados"],
};

function amount(p: PlantingRow, lang: "en" | "es"): string | null {
  if (typeof p.quantity !== "number" || p.quantity <= 0) return null;
  if (lang === "en") return amountLabel(p.quantity, p.quantity_unit);
  const names = UNIT_ES[p.quantity_unit ?? ""];
  return names ? `${p.quantity} ${p.quantity === 1 ? names[0] : names[1]}` : String(p.quantity);
}

/** "How much: 2 rows · 5 ft of each row." — what goes in, never the planting's private notes. */
function howMuch(p: PlantingRow, step: PlantingStep, lang: "en" | "es"): string | null {
  if (step === "pull") return null;
  const parts: string[] = [];
  const qty = amount(p, lang);
  if (qty) parts.push(qty);
  const feet = feetPerRow(p);
  // Feet of row mean nothing while it is still in trays, and an amount already in row feet says it once.
  if (feet && p.quantity_unit !== "row_ft" && !(step === "sow" && hasTrayStage(p))) {
    parts.push(lang === "es" ? `${feetText(feet)} pies de cada hilera` : `${feetText(feet)} ft of each row`);
  }
  if (parts.length === 0) return null;
  return `${lang === "es" ? "Cuánto" : "How much"}: ${parts.join(" · ")}.`;
}

/** Where a step happens: the tray sowing is in the greenhouse, everything else where the planting is. */
function stepLocation(
  p: PlantingRow,
  step: PlantingStep,
): Pick<StepContent, "location_place" | "location_quadrant" | "location_rows"> {
  if (step === "sow" && hasTrayStage(p)) {
    return { location_place: "greenhouse", location_quadrant: null, location_rows: null };
  }
  const area = p.location?.trim() || null;
  if (p.location_place || p.location_quadrant || p.location_rows) {
    return {
      location_place: p.location_place ?? "farm",
      location_quadrant: p.location_quadrant ?? null,
      location_rows: p.location_rows?.trim() || (p.location_quadrant ? null : area?.slice(0, 40)) || null,
    };
  }
  // Ground outside the numbered rows: its name rides in the rows box, which task cards print as written.
  return area
    ? { location_place: "farm", location_quadrant: null, location_rows: area.slice(0, 40) }
    : { location_place: null, location_quadrant: null, location_rows: null };
}

/** Title, Spanish title, detail, type and place for one step's task. */
export function stepContent(p: PlantingRow, step: PlantingStep): StepContent {
  const label = plantingLabel(p);
  const tray = hasTrayStage(p);
  // Plugs, cuttings and bulbs are planted, not sown.
  const planted = ["plugs", "cuttings", "bulbs"].includes(p.planting_stock ?? "");
  let title: string;
  let title_es: string;
  let type: StepContent["type"];
  if (step === "sow") {
    type = "sow";
    title = tray ? `Sow ${label} in trays` : planted ? `Plant ${label}` : `Sow ${label}`;
    title_es = tray ? `Sembrar ${label} en bandejas` : planted ? `Plantar ${label}` : `Sembrar ${label}`;
  } else if (step === "transplant") {
    type = "transplant";
    title = `Transplant ${label}`;
    title_es = `Trasplantar ${label}`;
  } else {
    type = "terminate";
    title = `Pull out ${label}`;
    title_es = `Arrancar ${label}`;
  }
  return {
    title,
    title_es,
    description: howMuch(p, step, "en"),
    description_es: howMuch(p, step, "es"),
    type,
    ...stepLocation(p, step),
  };
}

/** What the task list should hold for a step. */
export type StepWant = { state: "open"; due: string } | { state: "done" } | { state: "none" };

/**
 * For each step: still to do (and when), already done, or not a task at all.
 * A planting with `tasks_on` off, a cancelled one, or a step with no date
 * wants nothing.
 */
export function wantedSteps(p: PlantingRow): Record<PlantingStep, StepWant> {
  const out: Record<PlantingStep, StepWant> = { sow: { state: "none" }, transplant: { state: "none" }, pull: { state: "none" } };
  if (!p.tasks_on) return out;
  for (const e of plantingEvents(p)) {
    const step = stepForMilestone(e.kind);
    if (step) out[step] = e.done ? { state: "done" } : { state: "open", due: e.date };
  }
  return out;
}

// ── What the calendar wrote last time ────────────────────────────────

const TEXT_KEYS = ["title", "title_es", "description", "description_es"] as const;

interface Generated {
  title: string | null;
  title_es: string | null;
  description: string | null;
  description_es: string | null;
  assignees: string[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The text and people the calendar last wrote on a task (kept in `source_ref.gen`), so a hand edit is never overwritten. */
function readGenerated(sourceRef: unknown): Generated | null {
  const gen = asRecord(sourceRef).gen;
  if (!gen || typeof gen !== "object") return null;
  const g = gen as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    title: str(g.title),
    title_es: str(g.title_es),
    description: str(g.description),
    description_es: str(g.description_es),
    assignees: Array.isArray(g.assignees) ? g.assignees.filter((x): x is string => typeof x === "string") : [],
  };
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

function wantedAssignees(p: PlantingRow): string[] {
  return Array.from(new Set((p.task_assignee_ids ?? []).filter(Boolean)));
}

// ── The plan ─────────────────────────────────────────────────────────

/** A new `farm_tasks` row. */
export interface PlantingTaskInsert {
  farm_id: string;
  title: string;
  title_es: string;
  description: string | null;
  description_es: string | null;
  type: "sow" | "transplant" | "terminate";
  source: "planting";
  source_ref: Record<string, unknown>;
  generator_key: string;
  due_date: string;
  priority: number;
  status: "open";
  item_id: string | null;
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
  planting_id: string;
  planting_step: PlantingStep;
  assignee_ids: string[];
  assigned_to: string | null;
}

export interface PlantingTaskChange {
  id: string;
  patch: Record<string, unknown>;
}

export interface PlantingTaskPlan {
  inserts: PlantingTaskInsert[];
  changes: PlantingTaskChange[];
}

export interface PlanContext {
  farmId: string;
  /** Timestamp written on a task this run finishes or retires. */
  nowIso: string;
  /** Who is saving — recorded as `completed_by` on a task finished from the calendar. */
  actorId: string | null;
}

const isOpen = (t: PlantingTask) => t.status === "open" || t.status === "snoozed";

/** The task-list key of a planting's step — one row per planting and step, ever. */
export function plantingTaskKey(plantingId: string, step: PlantingStep): string {
  return `planting:${plantingId}:${step}`;
}

/** Bring an open task in line with the planting: date and place always, text and people only where nobody edited them. */
function refresh(task: PlantingTask, p: PlantingRow, step: PlantingStep, due: string): Record<string, unknown> {
  const c = stepContent(p, step);
  const patch: Record<string, unknown> = {};
  if (task.due_date !== due) patch.due_date = due;
  if ((task.location_place ?? null) !== c.location_place) patch.location_place = c.location_place;
  if ((task.location_quadrant ?? null) !== c.location_quadrant) patch.location_quadrant = c.location_quadrant;
  if ((task.location_rows ?? null) !== c.location_rows) patch.location_rows = c.location_rows;
  if ((task.item_id ?? null) !== (p.item_id ?? null)) patch.item_id = p.item_id ?? null;

  const gen = readGenerated(task.source_ref);
  const next: Generated = gen ? { ...gen } : { title: null, title_es: null, description: null, description_es: null, assignees: [] };
  let genChanged = !gen;
  for (const key of TEXT_KEYS) {
    const current = task[key] ?? null;
    if (gen && current !== gen[key]) continue; // edited by hand on the task list — leave it
    if (current !== c[key]) patch[key] = c[key];
    if (next[key] !== c[key]) {
      next[key] = c[key];
      genChanged = true;
    }
  }
  const want = wantedAssignees(p);
  const current = task.assignee_ids ?? [];
  if (!gen || sameSet(current, gen.assignees)) {
    if (!sameSet(current, want)) {
      patch.assignee_ids = want;
      patch.assigned_to = want[0] ?? null;
    }
    if (!sameSet(next.assignees, want)) {
      next.assignees = want;
      genChanged = true;
    }
  }
  if (genChanged) patch.source_ref = { ...asRecord(task.source_ref), planting_id: p.id, step, gen: next };
  return patch;
}

/**
 * What to add and change on the task list so it matches one planting.
 *
 *  - step still to do → its task exists, open, on the planting's date and place
 *  - step done        → its open task is finished
 *  - no such step     → the task the calendar made is retired ("superseded")
 *
 * A task someone cancelled on the task list stays cancelled: that was a
 * decision, and the calendar does not undo it. Tasks from other sources that
 * are tied to the planting (the recurring sow that became it) are only ever
 * finished here, never rewritten.
 */
export function planPlantingTasks(p: PlantingRow, tasks: PlantingTask[], ctx: PlanContext): PlantingTaskPlan {
  const plan: PlantingTaskPlan = { inserts: [], changes: [] };
  const wants = wantedSteps(p);

  for (const step of PLANTING_STEPS) {
    const want = wants[step];
    const linked = tasks.filter((t) => t.planting_id === p.id && t.planting_step === step);
    const own = linked.filter((t) => t.source === "planting");
    const live =
      linked.find(isOpen) ??
      linked.find((t) => t.status === "completed") ??
      own.find((t) => t.status === "superseded") ??
      own.find((t) => t.status === "cancelled") ??
      null;

    if (want.state === "open") {
      if (!live) {
        const c = stepContent(p, step);
        const assignees = wantedAssignees(p);
        plan.inserts.push({
          farm_id: ctx.farmId,
          title: c.title,
          title_es: c.title_es,
          description: c.description,
          description_es: c.description_es,
          type: c.type,
          source: "planting",
          source_ref: {
            planting_id: p.id,
            step,
            gen: { title: c.title, title_es: c.title_es, description: c.description, description_es: c.description_es, assignees },
          },
          generator_key: plantingTaskKey(p.id, step),
          due_date: want.due,
          priority: 2,
          status: "open",
          item_id: p.item_id ?? null,
          location_place: c.location_place,
          location_quadrant: c.location_quadrant,
          location_rows: c.location_rows,
          planting_id: p.id,
          planting_step: step,
          assignee_ids: assignees,
          assigned_to: assignees[0] ?? null,
        });
        continue;
      }
      if (live.source !== "planting" || live.status === "cancelled") continue;
      const patch = refresh(live, p, step, want.due);
      if (!isOpen(live)) {
        // Finished or retired, and the planting says the step is still to do: back on the list.
        Object.assign(patch, {
          status: "open",
          completed_at: null,
          completed_by: null,
          completion_notes: null,
          superseded_at: null,
          superseded_reason: null,
        });
      }
      if (Object.keys(patch).length > 0) plan.changes.push({ id: live.id, patch });
      continue;
    }

    if (want.state === "done") {
      for (const t of linked.filter(isOpen)) {
        plan.changes.push({
          id: t.id,
          patch: { status: "completed", completed_at: ctx.nowIso, completed_by: ctx.actorId, snoozed_until: null },
        });
      }
      continue;
    }

    for (const t of own.filter(isOpen)) {
      plan.changes.push({
        id: t.id,
        patch: {
          status: "superseded",
          superseded_at: ctx.nowIso,
          superseded_reason:
            p.status === "cancelled"
              ? "planting cancelled"
              : p.tasks_on
                ? "planting no longer has this step"
                : "planting keeps its tasks off the list",
          snoozed_until: null,
        },
      });
    }
  }
  return plan;
}

// ── Finishing and undoing from the task list ─────────────────────────

const SNAPSHOT_KEYS = ["sow_date", "transplant_date", "harvest_start", "harvest_end", "termination_date", "status"] as const;
export type PlantingSnapshot = Partial<Record<(typeof SNAPSHOT_KEYS)[number], string | null>>;

/** The planting's dates and status before a step is recorded — kept on the task so Undo can put them back. */
export function snapshotPlanting(p: PlantingRow): PlantingSnapshot {
  const out: PlantingSnapshot = {};
  for (const key of SNAPSHOT_KEYS) out[key] = p[key] ?? null;
  // A planting with no status reads as planned everywhere; say so, so the snapshot can be saved back.
  out.status = p.status ?? "planned";
  return out;
}

/** A snapshot read back from `source_ref.before`; null when it is not one. */
export function readSnapshot(sourceRef: unknown): PlantingSnapshot | null {
  const before = asRecord(sourceRef).before;
  if (!before || typeof before !== "object") return null;
  const b = before as Record<string, unknown>;
  const out: PlantingSnapshot = {};
  for (const key of SNAPSHOT_KEYS) {
    if (!(key in b)) continue;
    const v = b[key];
    if (v === null) out[key] = key === "status" ? "planned" : null;
    else if (key === "status" ? typeof v === "string" && v in STATUS_RANK : isIsoDate(v)) out[key] = v as string;
    else return null;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** True while nothing later than `step` has been recorded on the planting — the only time an Undo may roll it back. */
export function isLatestStep(p: PlantingRow, step: PlantingStep): boolean {
  return (p.status ?? "planned") === MILESTONE_STATUS[step];
}

/** The status a planting had before a step was recorded, when no snapshot was kept. */
export function statusBeforeStep(p: PlantingRow, step: PlantingStep): PlantingStatus {
  if (step === "sow") return "planned";
  if (step === "transplant") return isIsoDate(p.sow_date) ? "planted" : "planned";
  if (isIsoDate(p.harvest_start)) return "harvesting";
  return hasTrayStage(p) ? "growing" : "planted";
}

// ── A recurring sowing that was done ─────────────────────────────────

/** "How much: 5 feet of row." → 5. Only a plain "N feet / ft" counts. */
export function feetFromText(text: string | null | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)\s*(?:feet|foot|ft)\b/i.exec(text ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 && n <= 500 ? n : null;
}

export interface SowTaskForPlanting {
  description: string | null;
  item_id: string | null;
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
  source_ref: unknown;
}

export interface ItemForPlanting {
  id: string;
  name: string;
  category: string | null;
  days_to_maturity: number | null;
  /** "transplant" = started in trays; anything else is sown where it grows. */
  sow_method?: string | null;
  indoor_start_weeks?: number | null;
}

/**
 * The planting a finished recurring sow task stands for: sown on `sownOn`,
 * already "planted". The harvest window comes from the catalog's days to
 * maturity and lasts until the next sowing would take over (the task's
 * interval); with no days to maturity it has no harvest dates, so nothing is
 * promised to the kitchens.
 *
 *  - Sown where it grows (the usual case — radish, turnip): it sits where the
 *    task said and adds nothing to the task list; the recurring task was the
 *    sowing.
 *  - A crop the catalog starts in trays: it gets a transplant date, no row
 *    yet (the task's place was the greenhouse bench), and its transplant and
 *    pull-out go on the task list — otherwise the trays would have no next
 *    step anywhere.
 *
 * Returns a body for `sanitizePlantingInput`.
 */
export function plantingFromSowTask(task: SowTaskForPlanting, item: ItemForPlanting, sownOn: string, category: string): Record<string, unknown> {
  const interval = Number(asRecord(task.source_ref).interval_days);
  const harvestDays = Number.isFinite(interval) && interval > 0 ? Math.min(60, Math.max(7, Math.round(interval))) : 14;
  const dtm = item.days_to_maturity && item.days_to_maturity > 0 ? item.days_to_maturity : null;
  const tray = item.sow_method === "transplant";
  const weeks = item.indoor_start_weeks && item.indoor_start_weeks > 0 ? item.indoor_start_weeks : 4;
  const fieldDate = tray ? addDaysISO(sownOn, weeks * 7) : sownOn;
  const harvestStart = dtm ? addDaysISO(fieldDate, dtm) : null;
  const inGreenhouse = task.location_place === "greenhouse";
  const feet = feetFromText(task.description);
  return {
    crop_name: item.name,
    item_id: item.id,
    category,
    planting_stock: tray ? "transplants" : "seeds",
    growing_location: "in_ground",
    sow_date: sownOn,
    transplant_date: tray ? fieldDate : null,
    harvest_start: harvestStart,
    harvest_end: harvestStart ? addDaysISO(harvestStart, harvestDays) : null,
    termination_date: null,
    days_to_maturity: dtm,
    status: "planted",
    location_place: tray && inGreenhouse ? null : (task.location_place ?? "farm"),
    location_quadrant: tray && inGreenhouse ? null : task.location_quadrant,
    location_rows: tray && inGreenhouse ? null : task.location_rows,
    bed_feet: task.location_quadrant && !(tray && inGreenhouse) ? feet : null,
    notes: "From the recurring sow task.",
    tasks_on: tray,
  };
}
