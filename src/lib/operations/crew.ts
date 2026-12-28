import { addDaysISO, todayPacific } from "@/lib/utils";
import { effectiveAssigneeIds, isMicrogreenTask } from "@/lib/tasks/assign";
import { sanitizeLocation, type TaskLocation } from "@/lib/tasks/location";
import type { TaskPerson } from "@/lib/tasks/people";
import { dueStart, windowLabel } from "@/lib/tasks/due";
import { currentStagesOnly } from "@/lib/tasks/stages";
import { plantingEvents, plantingLabel } from "@/lib/planting-calendar/compute";
import { readStandardTasks } from "@/lib/planting-calendar/growing";
import { planPlantingTasks, stepContent } from "@/lib/planting-calendar/tasks";
import type { PlantingRow } from "@/lib/planting-calendar/types";

export type CrewTask = {
  location_place: string | null; location_quadrant: number | null; location_rows: string | null;
  id: string; title: string; type: string; due_date: string; due_kind?: string | null; status: string; source: string;
  assigned_to: string | null; assignee_ids: string[] | null;
  stage_group_id: string | null; stage_index: number | null;
  item_id: string | null; planting_id: string | null; planting_step: string | null;
  generator_key: string | null; microgreen_crop_id: string | null; microgreen_batch_id: string | null;
  completed_at: string | null; completed_by: string | null;
};
export type CrewItem = { id: string; category: string | null; standard_tasks: unknown };
export type CrewSuggestion = TaskLocation & {
  generator_key: string; title: string; title_es: string | null; description: string | null;
  description_es: string | null; due_date: string; item_id: string | null;
  type: "sow" | "transplant" | "maintenance" | "harvest";
  planting_id: string; planting_step: "sow" | "transplant" | "care" | null;
  source: "manual" | "planting"; source_ref: Record<string, unknown>;
};
export type CrewWork = TaskLocation & {
  id: string; title: string; due: string; window?: string; assignees: string[];
  ownerOnly: boolean; done: boolean; completedBy: string | null;
};
export type CrewData = { today: string; people: TaskPerson[]; work: CrewWork[]; suggestions: CrewSuggestion[] };

function alreadyScheduled(tasks: CrewTask[], candidate: CrewSuggestion) {
  return tasks.some(t => {
    if (t.generator_key === candidate.generator_key) return true;
    if (t.planting_id && t.planting_id !== candidate.planting_id) return false;
    if (t.planting_id && candidate.type !== "maintenance" &&
      (t.type === candidate.type || (candidate.planting_step && t.planting_step === candidate.planting_step))) return true;
    if (t.due_date !== candidate.due_date) return false;
    if (t.location_place && candidate.location_place && t.location_place !== candidate.location_place) return false;
    if (t.location_quadrant && candidate.location_quadrant && t.location_quadrant !== candidate.location_quadrant) return false;
    if (t.location_rows && candidate.location_rows && t.location_rows !== candidate.location_rows) return false;
    if (t.title.trim().toLowerCase() === candidate.title.trim().toLowerCase()) return true;
    // A hand-written weeding job and a watering job may share the same day.
    return !!candidate.item_id && t.item_id === candidate.item_id && t.type === candidate.type && t.type !== "maintenance";
  });
}

function suggest(today: string, plants: PlantingRow[], items: CrewItem[], tasks: CrewTask[]) {
  const catalog = new Map(items.map(i => [i.id, i]));
  const end = addDaysISO(today, 7);
  const suggestions: CrewSuggestion[] = [];
  for (const p of plants) {
    const item = catalog.get(p.item_id ?? "");
    // Tray work already has a dedicated owner-only generator. Never turn it into manual field work.
    if ([p.category, item?.category].some(c => /^micro/i.test(c ?? ""))) continue;
    if (!["planned", "planted", "growing", "harvesting"].includes(p.status ?? "")) continue;
    if ((p.termination_date && p.termination_date < today) || (p.harvest_end && p.harvest_end < today)) continue;
    const pending = plantingEvents(p).find(e => !e.done);
    const offer = (s: CrewSuggestion) => {
      if (s.due_date < today || s.due_date > end || (p.termination_date && s.due_date > p.termination_date)
        || (p.harvest_end && s.due_date > p.harvest_end)) return;
      if (!alreadyScheduled(tasks, s)) suggestions.push(s);
    };
    // The calendar is authoritative for English/Spanish step text, dates,
    // location and stable generator keys. Propose inserts only, never repairs.
    const planned = planPlantingTasks({ ...p, tasks_on: true }, [], {
      farmId: "", nowIso: "", actorId: null, today, standardTasks: readStandardTasks(item?.standard_tasks),
    });
    for (const step of planned.inserts) {
      if (step.type === "terminate" || step.planting_step === "pull") continue;
      if (step.planting_step !== "care" && step.planting_step !== pending?.kind) continue;
      // The calendar owns the recurring care plan. A one-off planting step
      // must not occupy a calendar key if sync is later enabled.
      if (step.planting_step === "care" && (p.status === "planned" || !p.tasks_on)) continue;
      offer({
        ...sanitizeLocation(step), generator_key: p.tasks_on ? step.generator_key : "crew:" + step.generator_key, type: step.type,
        title: step.title, title_es: step.title_es, description: step.description, description_es: step.description_es,
        due_date: step.due_date, item_id: step.item_id, planting_id: p.id, planting_step: step.planting_step,
        source: p.tasks_on ? "planting" : "manual", source_ref: step.source_ref,
      });
    }
    // A window opening prompts a field check, never a change to an order or a pick.
    if (pending?.kind === "harvest_start" && p.status !== "planned" && pending.date >= addDaysISO(today, -7)) {
      const crop = plantingLabel(p);
      offer({
        ...sanitizeLocation(stepContent(p,"transplant")), generator_key: "crew:harvest:" + p.id,
        title: "Check harvest readiness · " + crop, title_es: "Revisar si se puede cosechar · " + crop,
        description: "Check the crop in person. Use the harvest list to record actual picks.",
        description_es: "Revisa el cultivo. Registra lo que coseches en la lista de cosecha.",
        due_date: pending.date < today ? today : pending.date, item_id: p.item_id, planting_id: p.id,
        source: "manual", planting_step: null, source_ref: { window_start: pending.date }, type: "harvest",
      });
    }
  }
  return suggestions.sort((a,b) => a.due_date.localeCompare(b.due_date) || a.title.localeCompare(b.title));
}

export function buildCrew(today: string, people: TaskPerson[], tasks: CrewTask[], plants: PlantingRow[], items: CrewItem[]): CrewData {
  const first = new Map<string,number>();
  for (const t of tasks) {
    if (t.stage_group_id && t.stage_index != null && (t.status === "open" || t.status === "snoozed")) {
      first.set(t.stage_group_id, Math.min(first.get(t.stage_group_id) ?? Infinity, t.stage_index));
    }
  }
  const owner = people.find(p => p.role === "admin")?.id ?? null;
  const horizon = addDaysISO(today, 7);
  const open = currentStagesOnly(tasks.filter(t => t.status === "open" && dueStart(t) <= horizon), first);
  const done = tasks.filter(t => t.status === "completed" && t.completed_at && todayPacific(new Date(t.completed_at)) === today);
  const work = [...open, ...done].map(t => {
    const ownerOnly = isMicrogreenTask(t);
    return {
      ...sanitizeLocation(t), id: t.id, title: t.title, due: t.due_date, ...(windowLabel(t) ? { window: windowLabel(t)! } : {}),
      assignees: ownerOnly ? (owner ? [owner] : []) : effectiveAssigneeIds(t, owner),
      ownerOnly, done: t.status === "completed", completedBy: t.completed_by,
    };
  }).sort((a,b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  return { today, people, work, suggestions: suggest(today, plants, items, tasks) };
}

export function atSite<T extends TaskLocation>(rows: T[], site: string) {
  return rows.filter(row => site === "all" || (row.location_place ?? "unplaced") === site);
}

export function crewSummary(data: CrewData, site: string) {
  const work = atSite(data.work, site);
  return {
    overdue: work.filter(t => !t.done && t.due < data.today).length,
    due: work.filter(t => !t.done && t.due === data.today).length,
    suggested: atSite(data.suggestions, site).length,
    completed: work.filter(t => t.done).length,
  };
}

// The server re-derives every field from current records. A moved, renamed
// or rescheduled task must be reviewed again, even if the key is unchanged.
export function reviewKey(s: CrewSuggestion) {
  return JSON.stringify([s.generator_key, s.due_date, s.title, s.description, s.location_place,
    s.location_quadrant, s.location_rows, s.item_id, s.source]);
}
