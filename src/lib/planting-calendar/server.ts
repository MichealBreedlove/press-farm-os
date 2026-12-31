/**
 * Planting calendar — keeping `farm_tasks` and `plantings` in step (build 1).
 * Server only: every function takes the service-role client. The decisions
 * are in ./tasks.ts (pure, tested); this file reads, writes and nothing else.
 *
 *   syncPlantingTasks     after a planting is saved (or its crop's standard
 *                         jobs change): add / move / finish / retire its tasks
 *   retirePlantingTasks   before a planting is deleted
 *   afterTaskCompleted    a task was finished: the planting records the step,
 *                         or a recurring sowing becomes a planting
 *   afterTaskReopened     the finish was undone: put the planting back
 *
 * None of them throws — a planting or a task that saved must not come back as
 * an error because its other half could not be updated. Failures are logged
 * and, for a sync, returned for the page to mention.
 */

import { fetchAllRows } from "@/lib/fetch-all";
import type { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, todayPacific } from "@/lib/utils";
import type { Database, Json } from "@/types/database";
import { STATUS_RANK, applyMilestone, harvestWindow, plantingCategoryForItem, plantingEvents, plantingLabel, plantingWhere } from "./compute";
import { growingFromItem, readStandardTasks, type StandardTask } from "./growing";
import { lineSowDates, lineTraces, pickPlanting, pickSourcesByItem, readySoon, yieldReport, type CropYield, type HarvestRecord, type PickSource } from "./harvest-record";
import { DEFAULT_FIELD_LAYOUT, parseFieldLayout } from "./layout";
import { seedLogAmount } from "./seed-log-amount";
import { seedNeedFor, seedUnit, type PlantingSeedLog, type SeedLot } from "./seed-order";
import { toPlantingRow } from "./row";
import { sanitizePlantingInput } from "./sanitize";
import type { OrderedLine } from "./supply";
import type { DateSpan } from "./types";
import {
  isLatestStep,
  isPlantingStep,
  isPlantingTaskStep,
  planPlantingTasks,
  plantingFromSowTask,
  readSnapshot,
  snapshotPlanting,
  statusBeforeStep,
  type PlantingTask,
  type PlantingTaskInfo,
} from "./tasks";

type AdminClient = ReturnType<typeof createAdminClient>;
type TaskRecord = Database["public"]["Tables"]["farm_tasks"]["Row"];
type TaskInsert = Database["public"]["Tables"]["farm_tasks"]["Insert"];
type TaskUpdate = Database["public"]["Tables"]["farm_tasks"]["Update"];
type PlantingInsert = Database["public"]["Tables"]["plantings"]["Insert"];
type PlantingUpdate = Database["public"]["Tables"]["plantings"]["Update"];

const TASK_SELECT =
  "id, status, source, planting_id, planting_step, title, title_es, description, description_es, due_date, item_id, location_place, location_quadrant, location_rows, assignee_ids, source_ref";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function toInfo(t: Pick<TaskRecord, "id" | "planting_id" | "planting_step" | "title" | "due_date" | "status" | "assignee_ids">): PlantingTaskInfo | null {
  if (!t.planting_id || !isPlantingTaskStep(t.planting_step)) return null;
  return {
    id: t.id,
    planting_id: t.planting_id,
    step: t.planting_step,
    title: t.title,
    due_date: t.due_date,
    status: t.status,
    assignee_ids: t.assignee_ids ?? [],
  };
}

/**
 * What the kitchens ordered of these catalog items for delivery inside
 * `span` (build 19) — submitted, in-progress and fulfilled orders; drafts and
 * cancelled orders are not demand. Paginated: a busy two months of lines can
 * pass the 1,000-row cap. A failed read gives an empty list (the calendar then
 * shows supply with nothing to compare it to).
 */
export async function loadOrderedLines(admin: AdminClient, itemIds: string[], span: DateSpan): Promise<OrderedLine[]> {
  const ids = Array.from(new Set(itemIds.filter(Boolean)));
  if (ids.length === 0) return [];
  const { data, error } = await fetchAllRows<{
    quantity_requested: number | null;
    unit_type: string | null;
    availability_items: { item_id: string } | null;
    orders: { delivery_date: string } | null;
  }>((lo, hi) =>
    admin
      .from("order_items")
      .select("id, quantity_requested, unit_type, availability_items!inner ( item_id ), orders!inner ( delivery_date, status )")
      .in("availability_items.item_id", ids)
      .gte("orders.delivery_date", span.start)
      .lte("orders.delivery_date", span.end)
      .in("orders.status", ["submitted", "in_progress", "fulfilled"])
      .order("id")
      .range(lo, hi),
  );
  if (error) {
    console.error("[PLANTING] ordered lines read failed", error);
    return [];
  }
  return data.flatMap((row) =>
    row.availability_items?.item_id && row.orders?.delivery_date
      ? [{ itemId: row.availability_items.item_id, unit: row.unit_type, quantity: Number(row.quantity_requested) || 0, date: row.orders.delivery_date }]
      : [],
  );
}

/**
 * The tasks tied to plantings, for the calendar: all of them, or those of
 * `plantingIds`. Retired ("superseded") tasks are left out — they are steps
 * the planting no longer has.
 */
export async function loadPlantingTaskInfo(admin: AdminClient, plantingIds?: string[]): Promise<PlantingTaskInfo[]> {
  if (plantingIds && plantingIds.length === 0) return [];
  const base = admin
    .from("farm_tasks")
    .select("id, planting_id, planting_step, title, due_date, status, assignee_ids")
    .neq("status", "superseded");
  const { data, error } = await (plantingIds ? base.in("planting_id", plantingIds) : base.not("planting_id", "is", null))
    .order("due_date")
    .limit(2000);
  if (error) {
    console.error("[PLANTING] task read failed", error);
    return [];
  }
  return (data ?? []).flatMap((t) => toInfo(t) ?? []);
}

/** Each crop's standard jobs (build 4), by catalog item. A failed read means no care tasks this time, never an error. */
async function loadStandardTasks(admin: AdminClient, itemIds: (string | null)[]): Promise<Map<string, StandardTask[]>> {
  const out = new Map<string, StandardTask[]>();
  const ids = Array.from(new Set(itemIds.filter((id): id is string => !!id)));
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("items").select("id, standard_tasks").in("id", ids);
  if (error) {
    console.error("[PLANTING] standard jobs read failed", error);
    return out;
  }
  for (const item of data ?? []) out.set(item.id, readStandardTasks(item.standard_tasks));
  return out;
}

/** The plantings of a catalog item that are still in play — the ones a change to its standard jobs reaches. */
export async function activePlantingIdsForItem(admin: AdminClient, itemId: string): Promise<string[]> {
  const { data, error } = await admin
    .from("plantings")
    .select("id, status")
    .eq("item_id", itemId)
    .eq("tasks_on", true)
    .limit(500);
  if (error) {
    console.error("[PLANTING] plantings of item read failed", error);
    return [];
  }
  // A planting with no status reads as planned everywhere.
  return (data ?? []).filter((row) => row.status !== "cancelled" && row.status !== "terminated").map((row) => row.id);
}

/**
 * Make the task list match these plantings (see `planPlantingTasks`).
 * Returns their tasks as they now stand, and a message when something did
 * not save.
 */
export async function syncPlantingTasks(
  admin: AdminClient,
  farmId: string,
  plantingIds: string[],
  actorId: string | null,
): Promise<{ tasks: PlantingTaskInfo[]; error: string | null }> {
  const ids = Array.from(new Set(plantingIds.filter(Boolean)));
  if (ids.length === 0) return { tasks: [], error: null };
  let failed: string | null = null;
  try {
    const [plantingsRes, tasksRes] = await Promise.all([
      admin.from("plantings").select("*").in("id", ids),
      admin.from("farm_tasks").select(TASK_SELECT).in("planting_id", ids),
    ]);
    if (plantingsRes.error || tasksRes.error) {
      console.error("[PLANTING] task sync read failed", plantingsRes.error ?? tasksRes.error);
      return { tasks: [], error: "Its tasks could not be read." };
    }
    const tasks = (tasksRes.data ?? []) as PlantingTask[];
    const nowIso = new Date().toISOString();
    const today = todayPacific();
    const jobs = await loadStandardTasks(admin, (plantingsRes.data ?? []).map((row) => row.item_id));
    const inserts: TaskInsert[] = [];
    const changes: { id: string; patch: TaskUpdate }[] = [];
    for (const row of plantingsRes.data ?? []) {
      const plan = planPlantingTasks(toPlantingRow(row), tasks, {
        farmId,
        nowIso,
        actorId,
        today,
        standardTasks: row.item_id ? (jobs.get(row.item_id) ?? []) : [],
      });
      for (const insert of plan.inserts) inserts.push({ ...insert, source_ref: insert.source_ref as Json });
      for (const change of plan.changes) changes.push({ id: change.id, patch: change.patch as TaskUpdate });
    }
    if (inserts.length > 0) {
      const { error } = await admin.from("farm_tasks").insert(inserts);
      if (error) {
        console.error("[PLANTING] task insert failed", error);
        failed = "Its tasks could not be added to the task list.";
      }
    }
    for (const change of changes) {
      const { error } = await admin.from("farm_tasks").update(change.patch).eq("id", change.id);
      if (error) {
        console.error("[PLANTING] task update failed", error);
        failed = "Its tasks on the task list could not be updated.";
      }
    }
  } catch (err) {
    console.error("[PLANTING] task sync failed", err);
    failed = "Its tasks on the task list could not be updated.";
  }
  return { tasks: await loadPlantingTaskInfo(admin, ids), error: failed };
}

/** Before a planting is deleted: retire the open tasks the calendar made for it. */
export async function retirePlantingTasks(admin: AdminClient, plantingId: string, reason = "planting deleted"): Promise<void> {
  const { error } = await admin
    .from("farm_tasks")
    .update({ status: "superseded", superseded_at: new Date().toISOString(), superseded_reason: reason, snoozed_until: null })
    .eq("planting_id", plantingId)
    .eq("source", "planting")
    .in("status", ["open", "snoozed"]);
  if (error) console.error("[PLANTING] task retire failed", error);
}

// ── Harvest record (build 3) ─────────────────────────────────────────

export const HARVEST_SELECT = "id, planting_id, harvested_on, quantity, unit, source, order_item_id, notes, field_estimate, updated_at";

type HarvestRow = Pick<
  Database["public"]["Tables"]["planting_harvests"]["Row"],
  "id" | "planting_id" | "harvested_on" | "quantity" | "unit" | "source" | "order_item_id" | "notes"
> & { field_estimate?:boolean|null; updated_at?:string };

export function toHarvestRecord(row: HarvestRow): HarvestRecord {
  return {
    id: row.id,
    planting_id: row.planting_id,
    harvested_on: row.harvested_on,
    quantity: Number(row.quantity) || 0,
    unit: row.unit,
    source: row.source,
    order_item_id: row.order_item_id,
    notes: row.notes,
    field_estimate: row.field_estimate,
    updated_at: row.updated_at,
  };
}

/** Every harvest record (or one planting's), newest first. A failed read gives none. */
export async function loadHarvestRecords(admin: AdminClient, plantingId?: string): Promise<HarvestRecord[]> {
  const { data, error } = await fetchAllRows<HarvestRow>((lo, hi) => {
    const base = admin.from("planting_harvests").select(HARVEST_SELECT);
    return (plantingId ? base.eq("planting_id", plantingId) : base).order("harvested_on", { ascending: false }).order("id").range(lo, hi);
  });
  if (error) {
    console.error("[PLANTING] harvest records read failed", error);
    return [];
  }
  return data.map(toHarvestRecord);
}

/**
 * Planted against picked, by crop, for the Crop report: what each planting
 * was expected to give and what has been recorded. A failed read gives none.
 */
export async function loadYieldReport(admin: AdminClient, today: string): Promise<CropYield[]> {
  try {
    const [plantingsRes, itemsRes, layoutRes, records] = await Promise.all([
      admin.from("plantings").select("*").limit(2000),
      admin.from("items").select("id, name, yield_per_row_ft, yield_unit, harvest_window_days"),
      admin.from("farm_settings").select("key, value").eq("key", "field_layout"),
      loadHarvestRecords(admin),
    ]);
    if (plantingsRes.error || !plantingsRes.data) return [];
    const crops = new Map(
      (itemsRes.data ?? []).map((i) => [
        i.id,
        {
          name: i.name,
          yield_per_row_ft: i.yield_per_row_ft === null ? null : Number(i.yield_per_row_ft),
          yield_unit: i.yield_unit,
          harvest_window_days: i.harvest_window_days,
        },
      ]),
    );
    return yieldReport(plantingsRes.data.map(toPlantingRow), records, crops, parseFieldLayout(layoutRes.data?.[0]?.value), today);
  } catch (err) {
    console.error("[PLANTING] yield report failed", err);
    return [];
  }
}

/**
 * Pick sources for the grid and a trace per order line, from one read of the
 * plantings. A failed read gives neither — the order page must still open.
 */
export async function loadOrderTraces(
  admin: AdminClient,
  lines: { id: string; itemId: string | null }[],
  date: string,
): Promise<{ sources: Record<string, PickSource>; traces: Record<string, string> }> {
  const itemIds = Array.from(new Set(lines.flatMap((l) => (l.itemId ? [l.itemId] : []))));
  if (itemIds.length === 0) return { sources: {}, traces: {} };
  try {
    const lineIds = lines.map((l) => l.id);
    const [plantingsRes, recordsRes] = await Promise.all([
      admin.from("plantings").select("*").in("item_id", itemIds),
      admin.from("planting_harvests").select("planting_id, order_item_id").in("order_item_id", lineIds),
    ]);
    if (plantingsRes.error || !plantingsRes.data) return { sources: {}, traces: {} };
    const plantings = plantingsRes.data.map(toPlantingRow);
    return {
      sources: pickSourcesByItem(plantings, itemIds, date),
      traces: lineTraces(lines, plantings, recordsRes.data ?? [], date),
    };
  } catch (err) {
    console.error("[PLANTING] order traces read failed", err);
    return { sources: {}, traces: {} };
  }
}

/**
 * For a chef's order page: when each line's crop was sown ("Sown Nov 23").
 * The chef's own client cannot read plantings, so this runs with the
 * service-role client and hands back ONLY that short text per line — no
 * place, no notes, no amounts. A failed read gives none.
 */
export async function loadLineSowDates(admin: AdminClient, lines: { id: string; itemId: string | null }[], date: string): Promise<Record<string, string>> {
  const itemIds = Array.from(new Set(lines.flatMap((l) => (l.itemId ? [l.itemId] : []))));
  if (itemIds.length === 0) return {};
  try {
    const [plantingsRes, recordsRes] = await Promise.all([
      admin.from("plantings").select("*").in("item_id", itemIds),
      admin.from("planting_harvests").select("planting_id, order_item_id").in("order_item_id", lines.map((l) => l.id)),
    ]);
    if (plantingsRes.error || !plantingsRes.data) return {};
    return lineSowDates(lines, plantingsRes.data.map(toPlantingRow), recordsRes.data ?? [], date);
  } catch (err) {
    console.error("[PLANTING] sow dates read failed", err);
    return {};
  }
}

export interface ReadySoonLine {
  plantingId: string;
  label: string;
  where: string | null;
  /** The first day the plan says it can be picked. */
  firstHarvest: string;
}

/** Plantings whose first harvest comes up in the next `days` days — a nudge to put them on the availability list. */
export async function loadReadySoon(admin: AdminClient, today: string, days = 7): Promise<ReadySoonLine[]> {
  try {
    const { data, error } = await admin.from("plantings").select("*").gte("harvest_start", today).lte("harvest_start", addDaysISO(today, days));
    if (error || !data) return [];
    return readySoon(data.map(toPlantingRow), today, days).map((p) => ({
      plantingId: p.id,
      label: plantingLabel(p),
      where: plantingWhere(p),
      firstHarvest: harvestWindow(p)?.start ?? today,
    }));
  } catch (err) {
    console.error("[PLANTING] ready-soon read failed", err);
    return [];
  }
}

/**
 * Where each ordered crop is picked on a delivery date, for the pick lists.
 * Only crops the calendar has a planting of get an entry. A failed read gives
 * none — the pick list must still open.
 */
export async function loadPickSources(admin: AdminClient, itemIds: string[], date: string): Promise<Record<string, PickSource>> {
  const ids = Array.from(new Set(itemIds.filter(Boolean)));
  if (ids.length === 0) return {};
  try {
    const { data, error } = await admin.from("plantings").select("*").in("item_id", ids);
    if (error || !data) return {};
    return pickSourcesByItem(data.map(toPlantingRow), ids, date);
  } catch (err) {
    console.error("[PLANTING] pick sources read failed", err);
    return {};
  }
}

/**
 * Pick-list lines were just ticked as picked, or un-ticked.
 *
 * Ticked: each line's amount (what was ordered, or what was filled when the
 * line is short) is recorded against the planting of that crop that is in
 * harvest — today, or failing that on the delivery date (a pick ticked the
 * evening before). A crop with no planting in harvest records nothing: most
 * of the catalog is not planted through the calendar. One record per line.
 * Migration 126 atomically handles any uncheck, including remaining credit.
 *
 * Never throws — a pick that saved must not fail because of the record.
 */
export async function recordPicks(
  admin: AdminClient,
  lineIds: string[],
  picked: boolean,
  actorId: string | null,
  // A validated Pacific day from the field queue, or each order's day for delayed fulfillment.
  occurredOn?: string,
): Promise<void> {
  const ids = Array.from(new Set(lineIds.filter(Boolean)));
  if (ids.length === 0) return;
  try {
    // adjust_field_estimate (126) already removed the untouched estimate
    // for zero credit or reduced it to the remaining amount. A second delete
    // here could erase a later pick, a measurement or a manager correction.
    if (!picked) return;

    // Checking a whole row after one kitchen was already picked, or retrying
    // after a lost response, must not erase measured amounts or corrections.
    const { data: recorded, error: readError } = await admin.from("planting_harvests")
      .select("order_item_id").in("order_item_id", ids);
    if (readError || !recorded) {
      console.error("[PLANTING] existing harvest record read failed", readError);
      return;
    }
    const existing = new Set(recorded.map(r => r.order_item_id));
    const missing = ids.filter(id => !existing.has(id));
    if (!missing.length) return;

    const { data: lines, error: lineError } = await admin
      .from("order_items")
      .select("id, quantity_requested, quantity_fulfilled, is_shorted, unit_type, availability_items ( item_id, items ( unit_type ) ), orders ( delivery_date )")
      .in("id", missing);
    if (lineError || !lines) {
      console.error("[PLANTING] picked lines read failed", lineError);
      return;
    }
    type Line = {
      id: string;
      quantity_requested: number | null;
      quantity_fulfilled: number | null;
      is_shorted: boolean | null;
      unit_type: string | null;
      availability_items: { item_id: string | null; items: { unit_type: string | null } | null } | null;
      orders: { delivery_date: string | null } | null;
    };
    const rows = lines as unknown as Line[];
    const itemIds = Array.from(new Set(rows.flatMap((l) => (l.availability_items?.item_id ? [l.availability_items.item_id] : []))));
    if (itemIds.length === 0) return;
    const { data: plantingRows, error: plantingError } = await admin.from("plantings").select("*").in("item_id", itemIds);
    if (plantingError || !plantingRows || plantingRows.length === 0) return;
    const farmOf = new Map(plantingRows.map((p) => [p.id, p.farm_id]));
    const plantings = plantingRows.map(toPlantingRow);

    const today = todayPacific();
    const inserts: Database["public"]["Tables"]["planting_harvests"]["Insert"][] = [];
    for (const line of rows) {
      const itemId = line.availability_items?.item_id;
      const quantity = Number(line.is_shorted ? line.quantity_fulfilled : line.quantity_requested) || 0;
      if (!itemId || quantity <= 0) continue;
      const day = occurredOn === "delivery" ? line.orders?.delivery_date : occurredOn ?? today;
      if (!day) continue;
      const planting = pickPlanting(plantings, itemId, day)
        ?? (!occurredOn && line.orders?.delivery_date ? pickPlanting(plantings, itemId, line.orders.delivery_date) : null);
      const farmId = planting ? farmOf.get(planting.id) : null;
      if (!planting || !farmId) continue;
      const unit =
        (line.unit_type ?? "").trim().toLowerCase() ||
        (line.availability_items?.items?.unit_type ?? "").split(",").map((u) => u.trim().toLowerCase()).filter(Boolean)[0] ||
        "ea";
      inserts.push({ farm_id: farmId, planting_id: planting.id, harvested_on: day, quantity, unit, source: "pick", order_item_id: line.id, created_by: actorId });
    }
    if (inserts.length === 0) return;
    const { error } = await admin.from("planting_harvests").insert(inserts);
    // If two checklists raced, the unique line index rejected the entire
    // batch. Retry individual lines without replacing the winner's record.
    if (error?.code === "23505" && inserts.length > 1) {
      for (const row of inserts) {
        const { error: retry } = await admin.from("planting_harvests").insert(row);
        if (retry && retry.code !== "23505") console.error("[PLANTING] harvest record retry failed", retry);
      }
    } else if (error && error.code !== "23505") console.error("[PLANTING] harvest record failed", error);
  } catch (err) {
    console.error("[PLANTING] recordPicks failed", err);
  }
}

// ── Seed used by a sowing (build 5) ──────────────────────────────────

type PlantingRecord = Database["public"]["Tables"]["plantings"]["Row"];

/** The note on a seed log entry the calendar wrote — the only entries it ever removes. */
export const SEED_LOG_NOTE = "Logged from the Planting Calendar.";

/**
 * Keep the seed log in step with a planting that has a seed lot picked.
 *
 *  - It was planned and is now sown: the seed it took is logged against the
 *    lot — the amount given (`seedUsed`), or, when the lot is counted in seeds
 *    and the need can be worked out (feet × seeds per foot, cells × seeds per
 *    cell), that. One entry per planting: a second sowing mark adds nothing.
 *  - It was sown and is planned again (the mark was undone): the entry this
 *    made is removed. Entries logged by hand on the seed's page are never
 *    touched.
 *
 * Returns a line for the page when a lot is picked but nothing could be
 * logged, so a deduction is never silently skipped. Never throws.
 */
export async function syncSeedLog(
  admin: AdminClient,
  statusBefore: string | null,
  after: PlantingRecord,
  seedUsed: number | null,
): Promise<string | null> {
  try {
    const was = STATUS_RANK[statusBefore ?? "planned"] ?? 0;
    const now = after.status === "cancelled" ? 0 : (STATUS_RANK[after.status ?? "planned"] ?? 0);
    if (was >= 1 && now === 0) {
      const { error } = await admin.from("seed_sowings").delete().eq("planting_id", after.id).eq("notes", SEED_LOG_NOTE);
      if (error) return "Check the seed log before recording any more use. The automatic entry could not be removed.";
      return null;
    }
    // Plants bought in have no sowing to take seed.
    if (!(was === 0 && now >= 1) || !after.seed_id || !after.sow_date) return null;

    const review = "Sown. Check the linked seed log before recording any more use.";
    const { data: existing, error: lookupError } = await admin.from("seed_sowings")
      .select("seed_id, amount_used").eq("planting_id", after.id).limit(2);
    if (lookupError || !existing) return review;
    if (existing.length) {
      return existing.length === 1 && existing[0].seed_id === after.seed_id &&
        Number(existing[0].amount_used) > 0 ? null : review;
    }
    const { data: lot, error: lotError } = await admin.from("seeds")
      .select("id, item_id, variety, quantity_unit, seeds_per_unit, status")
      .eq("id", after.seed_id).eq("farm_id", after.farm_id).maybeSingle();
    if (lotError || !lot || lot.status === "discarded" || lot.status === "exhausted" ||
        (after.item_id && lot.item_id !== after.item_id)) return review;
    const label = lot.variety || "the selected lot";
    let amount = seedUsed;
    const perUnit = seedUnit(lot.quantity_unit) === "seeds" ? 1 : Number(lot.seeds_per_unit);
    if (amount === null && Number.isFinite(perUnit) && perUnit > 0 && after.item_id) {
      const [item, layout] = await Promise.all([
        admin.from("items").select("seeds_per_row_ft, seeds_per_cell")
          .eq("id", after.item_id).eq("farm_id", after.farm_id).maybeSingle(),
        admin.from("farm_settings").select("value").eq("farm_id", after.farm_id).eq("key", "field_layout").maybeSingle(),
      ]);
      if (!item.error && item.data) {
        // Missing layout data must not invent a row length. Explicit bed
        // feet and confirmed tray counts remain independently usable.
        const saved = parseFieldLayout(layout.error ? null : layout.data?.value);
        const need = seedNeedFor(toPlantingRow(after), growingFromItem(item.data),
          saved === DEFAULT_FIELD_LAYOUT ? {quadrants:{}} : saved);
        if (need.seeds !== null) amount = need.seeds / perUnit;
      }
    }
    if (amount === null) return `Sown. The amount is not known, so no seed was taken off ${label}. Check the planting and record actual use.`;
    const used = seedLogAmount(amount);
    if (used === null) return `Sown. No seed was taken off ${label}. Check the unit and amount. The log records positive amounts to two decimals.`;
    // The planting UUID makes competing automatic saves mutually exclusive
    // under the existing primary key. Manual entries keep their own IDs.
    const { error } = await admin.from("seed_sowings").insert({
      id: after.id, seed_id: lot.id, planting_id: after.id, amount_used: used,
      sown_on: after.sow_date, notes: SEED_LOG_NOTE,
    });
    return error ? review : null;
  } catch {
    return "Check the seed log. The change in seed use could not be verified.";
  }
}

/** Seed on the shelf that a planting can be sown from: lots that are not used up or discarded. */
export async function loadSeedLots(admin: AdminClient): Promise<SeedLot[]> {
  const { data, error } = await admin
    .from("seeds_with_on_hand")
    .select("id, item_id, variety, on_hand, quantity_unit, status, packed_for_year")
    .order("variety")
    .limit(2000);
  if (error) {
    console.error("[PLANTING] seed lots read failed", error);
    return [];
  }
  // Seeds in each unit lives on the table, not the view.
  const { data: each } = await admin.from("seeds").select("id, seeds_per_unit").not("seeds_per_unit", "is", null).limit(2000);
  const perUnit = new Map((each ?? []).map((r) => [r.id, Number(r.seeds_per_unit) || null]));
  return (data ?? []).flatMap((s) =>
    s.id
      ? [{ id: s.id, itemId: s.item_id, variety: s.variety, onHand: Number(s.on_hand) || 0, unit: s.quantity_unit ?? "", status: s.status, packedForYear: s.packed_for_year, seedsPerUnit: perUnit.get(s.id) ?? null }]
      : [],
  );
}

/** The seed log entries tied to plantings (or to one), newest first — the calendar shows the latest per planting. */
export async function loadPlantingSeedLogs(admin: AdminClient, plantingId?: string): Promise<PlantingSeedLog[]> {
  const base = admin.from("seed_sowings").select("planting_id, seed_id, amount_used, sown_on");
  const { data, error } = await (plantingId ? base.eq("planting_id", plantingId) : base.not("planting_id", "is", null))
    .order("sown_on", { ascending: false })
    .limit(2000);
  if (error) {
    console.error("[PLANTING] seed log read failed", error);
    return [];
  }
  return (data ?? []).flatMap((row) =>
    row.planting_id ? [{ planting_id: row.planting_id, seed_id: row.seed_id, amount_used: Number(row.amount_used) || 0, sown_on: row.sown_on }] : [],
  );
}

async function loadPlanting(admin: AdminClient, id: string) {
  const { data } = await admin.from("plantings").select("*").eq("id", id).maybeSingle();
  return data ?? null;
}

/** Save a change to a planting's dates / status through the same cleaner the API uses (it also keeps `season` right). */
async function patchPlanting(admin: AdminClient, id: string, patch: Record<string, unknown>, statusBefore?: string | null): Promise<boolean> {
  const { values, error: invalid } = sanitizePlantingInput(patch, { partial: true });
  if (invalid || Object.keys(values).length === 0) return false;
  const { data, error } = await admin.from("plantings").update(values as PlantingUpdate).eq("id", id).select().maybeSingle();
  if (error) console.error("[PLANTING] planting update failed", error);
  // A sowing finished (or un-finished) from the task list takes its seed off the lot too.
  if (!error && data && statusBefore !== undefined) {
    const notice = await syncSeedLog(admin, statusBefore, data, null);
    if (notice) console.warn("[PLANTING] Verify seed use after a task status change.");
  }
  return !error;
}

type CompletedTask = Pick<
  TaskRecord,
  | "id"
  | "source"
  | "type"
  | "item_id"
  | "planting_id"
  | "planting_step"
  | "description"
  | "location_place"
  | "location_quadrant"
  | "location_rows"
  | "source_ref"
>;

/**
 * A task was just marked finished.
 *
 *  - A planting's step: the planting records it as done today, later dates
 *    move by the slip (`applyMilestone`), and its other tasks follow. What the
 *    planting looked like before is kept on the task so Undo can restore it.
 *  - A recurring sow ("Sow Radish (recurring every 14d)"): that sowing now
 *    exists, so it becomes a planting — or is tied to the one already on the
 *    calendar for the same crop within three days.
 */
export async function afterTaskCompleted(admin: AdminClient, farmId: string, task: CompletedTask, actorId: string | null): Promise<void> {
  try {
    const today = todayPacific();
    if (task.planting_id && isPlantingStep(task.planting_step)) {
      const row = await loadPlanting(admin, task.planting_id);
      if (!row) return;
      const planting = toPlantingRow(row);
      const event = plantingEvents(planting).find((e) => e.kind === task.planting_step);
      if (event && !event.done) {
        const saved = await patchPlanting(admin, planting.id, applyMilestone(planting, event.kind, today), planting.status);
        if (saved) {
          await admin
            .from("farm_tasks")
            .update({ source_ref: { ...asRecord(task.source_ref), before: snapshotPlanting(planting) } as Json })
            .eq("id", task.id);
        }
      }
      await syncPlantingTasks(admin, farmId, [planting.id], actorId);
      return;
    }

    if (task.source !== "recurring-item" || task.type !== "sow" || !task.item_id) return;
    const { data: item } = await admin
      .from("items")
      .select("id, name, category, days_to_maturity, sow_method, indoor_start_weeks")
      .eq("id", task.item_id)
      .maybeSingle();
    if (!item) return;

    // Already on the calendar (added by hand, sow date within three days)? Tie the task to it.
    const { data: near } = await admin
      .from("plantings")
      .select("*")
      .eq("farm_id", farmId)
      .eq("item_id", item.id)
      .gte("sow_date", addDaysISO(today, -3))
      .lte("sow_date", addDaysISO(today, 3))
      .order("sow_date")
      .limit(10);
    const match = (near ?? []).find((p) => p.status === "planned" || p.status === "planted");
    if (match) {
      const planting = toPlantingRow(match);
      const ref: Record<string, unknown> = { ...asRecord(task.source_ref) };
      if (planting.status === "planned") {
        const saved = await patchPlanting(admin, planting.id, applyMilestone(planting, "sow", today), planting.status);
        if (saved) ref.before = snapshotPlanting(planting);
      }
      await admin.from("farm_tasks").update({ planting_id: planting.id, planting_step: "sow", source_ref: ref as Json }).eq("id", task.id);
      await syncPlantingTasks(admin, farmId, [planting.id], actorId);
      return;
    }

    const { values, error: invalid } = sanitizePlantingInput(
      plantingFromSowTask(task, item, today, plantingCategoryForItem(item.category)),
      { fallbackYear: Number(today.slice(0, 4)) },
    );
    if (invalid) {
      console.error("[PLANTING] recurring sow → planting rejected", invalid);
      return;
    }
    const { data: made, error } = await admin
      .from("plantings")
      .insert({ ...values, farm_id: farmId } as PlantingInsert)
      .select("id, updated_at")
      .single();
    if (error || !made) {
      console.error("[PLANTING] recurring sow → planting failed", error);
      return;
    }
    await admin
      .from("farm_tasks")
      .update({ planting_id: made.id, planting_step: "sow", source_ref: { ...asRecord(task.source_ref), made_planting: true, made_version: made.updated_at ?? null } as Json })
      .eq("id", task.id);
    // A tray start has more steps ahead of it; a direct sowing has none and this adds nothing.
    await syncPlantingTasks(admin, farmId, [made.id], actorId);
  } catch (err) {
    console.error("[PLANTING] afterTaskCompleted failed", err);
  }
}

type ReopenedTask = Pick<TaskRecord, "id" | "source" | "planting_id" | "planting_step" | "source_ref">;

/**
 * A finished task was reopened (the "oops, wrong one" button).
 *
 * The planting goes back to how it was — but only while that step is still
 * the latest thing recorded on it. Once a later step is on record the earlier
 * one stays done, and the sync below marks the task finished again.
 * A planting that only exists because a recurring sow was finished is removed.
 */
export async function afterTaskReopened(admin: AdminClient, farmId: string, task: ReopenedTask): Promise<void> {
  try {
    if (!task.planting_id || !isPlantingStep(task.planting_step)) return;
    const step = task.planting_step;
    const row = await loadPlanting(admin, task.planting_id);
    if (!row) return;
    const planting = toPlantingRow(row);
    const ref = asRecord(task.source_ref);

    if (task.source === "recurring-item") {
      if (ref.made_planting === true && isLatestStep(planting, "sow")) {
        // Only the original, untouched sowing belongs to this undo. The
        // database guards both the dependent rows and task retirement.
        if (row.updated_at && ref.made_version !== row.updated_at) return;
        const [harvests, uses] = await Promise.all([
          admin.from("planting_harvests").select("id").eq("planting_id", planting.id).limit(1),
          admin.from("seed_sowings").select("id").eq("planting_id", planting.id).limit(1),
        ]);
        if (harvests.error || uses.error || harvests.data?.length !== 0 || uses.data?.length !== 0) return;
        let deletion = admin.from("plantings").delete().eq("farm_id", farmId).eq("id", planting.id).eq("status", "planted");
        if (row.updated_at) deletion = deletion.eq("updated_at", row.updated_at);
        const removed = await deletion.select("id").maybeSingle();
        if (removed.error || !removed.data) return;
        const { made_planting: _made, made_version: _version, before: _before, ...rest } = ref;
        await admin.from("farm_tasks").update({ planting_id: null, planting_step: null, source_ref: rest as Json }).eq("id", task.id);
        return;
      }
      if (ref.made_planting !== true && isLatestStep(planting, "sow")) {
        // An already planted match was only linked. It has no prior
        // state to restore, and its existing seed use belongs to it.
        const before = readSnapshot(ref);
        if (before && !await patchPlanting(admin, planting.id, before, planting.status)) return;
        const { before: _before, ...rest } = ref;
        await admin.from("farm_tasks").update({ planting_id: null, planting_step: null, source_ref: rest as Json }).eq("id", task.id);
        await syncPlantingTasks(admin, farmId, [planting.id], null);
      }
      return;
    }

    const event = plantingEvents(planting).find((e) => e.kind === step);
    if (event?.done && isLatestStep(planting, step)) {
      await patchPlanting(admin, planting.id, readSnapshot(ref) ?? { status: statusBeforeStep(planting, step) }, planting.status);
      if ("before" in ref) {
        const { before: _before, ...rest } = ref;
        await admin.from("farm_tasks").update({ source_ref: rest as Json }).eq("id", task.id);
      }
    }
    await syncPlantingTasks(admin, farmId, [planting.id], null);
  } catch (err) {
    console.error("[PLANTING] afterTaskReopened failed", err);
  }
}
