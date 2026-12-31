/** Build a complete plan, then reconcile only this farm's generated work. */
import { loadSowPlanInput } from "@/lib/microgreens/plan-input";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeSowPlan } from "@/lib/microgreens/sowPlan";
import type {
  AdvanceTask,
  HarvestTask,
  SowTask,
} from "@/lib/microgreens/types";
import { todayIso } from "./dates";

type AdminClient = ReturnType<typeof createAdminClient>;

interface TaskRow {
  farm_id: string;
  title: string;
  description: string | null;
  type: "sow" | "harvest" | "maintenance";
  source: "microgreens-auto";
  source_ref: Record<string, unknown>;
  generator_key: string;
  due_date: string;
  priority: 1 | 2;
  status: "open";
  microgreen_crop_id: string | null;
  microgreen_batch_id: string | null;
  item_id: string | null;
  /** Every microgreen task happens in the greenhouse (Micheal 2026-11-21). */
  location_place: "greenhouse";
}

function sowTaskRow(farmId: string, task: SowTask, today: string): TaskRow {
  const summary = task.expected_demands
    .map((d) => `${d.quantity} ${d.unit.toUpperCase()}`)
    .join(" + ");
  return {
    farm_id: farmId,
    title: `Sow ${task.trays_to_sow} tray${task.trays_to_sow === 1 ? "" : "s"} ${task.crop.name}`,
    description: `For delivery ${task.delivery_date}. Demand: ${summary || "trays-only"}.${
      task.missing_yield_config ? " ⚠ Missing yield_per_tray config." : ""
    }`,
    type: "sow",
    source: "microgreens-auto",
    source_ref: {
      crop_id: task.crop.id,
      delivery_date: task.delivery_date,
      trays_to_sow: task.trays_to_sow,
      trays_needed: task.trays_needed,
      trays_in_flight: task.trays_in_flight,
      expected_demands: task.expected_demands,
    },
    generator_key: `mg:sow:${task.crop.id}:${task.delivery_date}`,
    due_date: task.sow_date,
    priority: task.sow_date <= today ? 1 : 2,
    status: "open",
    location_place: "greenhouse",
    microgreen_crop_id: task.crop.id,
    microgreen_batch_id: null,
    item_id: task.crop.item_id,
  };
}

function advanceTaskRow(farmId: string, task: AdvanceTask, today: string): TaskRow {
  return {
    farm_id: farmId,
    title: `Move ${task.crop.name} tray ${task.tray.tray_label} → ${task.to_status}`,
    description: `Transition from ${task.from_status} to ${task.to_status}.`,
    type: "maintenance",
    source: "microgreens-auto",
    source_ref: {
      tray_id: task.tray.id,
      from_status: task.from_status,
      to_status: task.to_status,
    },
    generator_key: `mg:advance:${task.tray.id}:${task.to_status}`,
    due_date: today,
    priority: 1,
    status: "open",
    location_place: "greenhouse",
    microgreen_crop_id: task.crop.id,
    microgreen_batch_id: task.tray.batch_id,
    item_id: task.crop.item_id,
  };
}

function harvestTaskRow(farmId: string, task: HarvestTask, today: string): TaskRow {
  return {
    farm_id: farmId,
    title: `Harvest ${task.crop.name} tray ${task.tray.tray_label}`,
    description:
      task.kind === "continuous-ongoing"
        ? "Continuous harvest — ongoing cuts."
        : `Single-cut harvest. ${task.days_since_sow}d since sow.`,
    type: "harvest",
    source: "microgreens-auto",
    source_ref: {
      tray_id: task.tray.id,
      kind: task.kind,
      days_since_sow: task.days_since_sow,
    },
    generator_key: `mg:harvest:${task.tray.id}:${task.tray.sow_date}`,
    due_date: today,
    priority: 1,
    status: "open",
    location_place: "greenhouse",
    microgreen_crop_id: task.crop.id,
    microgreen_batch_id: task.tray.batch_id,
    item_id: task.crop.item_id,
  };
}

export interface RegenerateResult {
  generated: number;
  inserted: number;
  superseded: number;
}

export async function reconcileGeneratedTasks(
  admin: AdminClient,
  farmId: string,
  source: "microgreens-auto" | "recurring-item",
  rows: object[],
  activeItemIds: string[] = [],
): Promise<RegenerateResult> {
  const { data, error } = await (admin as any).rpc("reconcile_growing_tasks", {
    p_farm: farmId, p_source: source, p_rows: rows, p_active: activeItemIds,
  });
  if (error || !data) throw new Error("The farm task list could not be synchronized. Retry before relying on it.");
  return { generated: rows.length, inserted: data.inserted, superseded: data.superseded };
}

export async function regenerateMicrogreensTasks(
  admin: AdminClient,
  farmId: string,
  now: Date = new Date(),
): Promise<RegenerateResult> {
  const today = todayIso(now);
  const plan = computeSowPlan(await loadSowPlanInput(admin, now, farmId));

  const rows: TaskRow[] = [];
  for (const t of [...plan.sow_today, ...plan.overdue.sow]) {
    rows.push(sowTaskRow(farmId, t, today));
  }
  for (const t of [...plan.advance_today, ...plan.overdue.advance]) {
    rows.push(advanceTaskRow(farmId, t, today));
  }
  for (const t of [...plan.harvest_today, ...plan.overdue.harvest]) {
    rows.push(harvestTaskRow(farmId, t, today));
  }

  return reconcileGeneratedTasks(admin, farmId, "microgreens-auto", rows);
}
