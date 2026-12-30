import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { fetchAllRows } from "@/lib/fetch-all";
import { previewOnly } from "@/lib/operations/preview";
import { buildSchedule, parseSowing, ScheduleProblem, type SowInput, type SowState } from "@/lib/planning/scheduling";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { listTaskPeople } from "@/lib/tasks/people";
import { todayPacific } from "@/lib/utils";

type Admin = ReturnType<typeof createAdminClient>;
const problem = (error: string, status = 400) => NextResponse.json({ error }, { status });
const stale = "The plan, crew or available space changed. Refresh and review the schedule again.";

/** Same projections as the approval transaction. No write RPC is needed to
 * review a plan, including on previews running before migration 127. */
async function readState(db: Admin, farmId: string, v: SowInput): Promise<SowState> {
  const [item, recipes] = await Promise.all([
    db.from("items").select("id,name,category,unit_type,seasonal_months,standard_tasks,recurring_sow_active,recurring_sow_interval_days,recurring_sow_anchor_date")
      .eq("id", v.itemId).eq("farm_id", farmId).eq("is_archived", false).single(),
    db.from("microgreen_crops").select("id,name,variety").eq("farm_id", farmId)
      .eq("item_id", v.itemId).eq("is_active", true).order("id").limit(2),
  ]);
  if (item.error || !item.data || recipes.error || !recipes.data) throw new ScheduleProblem("Check this crop and its active recipe in the catalog.");
  const base = { item: item.data, recipes: recipes.data };
  if (v.method === "trays") {
    const [trayTasks, batches] = await Promise.all([
      fetchAllRows<SowState["trayTasks"][number]>((lo, hi) => db.from("farm_tasks").select("id,microgreen_crop_id,due_date,starts_on")
        .eq("farm_id", farmId).eq("type", "sow").not("microgreen_crop_id", "is", null)
        .in("status", ["open", "snoozed", "completed"]).gte("due_date", v.today).order("id").range(lo, hi)),
      fetchAllRows<SowState["batches"][number]>((lo, hi) => db.from("microgreen_batches").select("id,crop_id,sow_date")
        .gte("sow_date", v.today).order("id").range(lo, hi)),
    ]);
    if (trayTasks.error || batches.error) throw new Error("Tray plan unavailable");
    return { ...base, fields: [], layout: null, trayTasks: trayTasks.data, batches: batches.data };
  }
  const [layout, fields, fieldTasks] = await Promise.all([
    db.from("farm_settings").select("value").eq("farm_id", farmId).eq("key", "field_layout").maybeSingle(),
    fetchAllRows<unknown>((lo, hi) => db.from("plantings")
      .select("id,crop_name,item_id,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,bed_feet,quantity,quantity_unit,location_place,location_quadrant,location_rows,harvest_size")
      .eq("farm_id", farmId).or("status.is.null,status.not.in.(terminated,cancelled)").order("id").range(lo, hi)),
    fetchAllRows<{ id: string; due_date: string; starts_on: string }>((lo, hi) => db.from("farm_tasks").select("id,due_date,starts_on")
      .eq("farm_id", farmId).eq("item_id", v.itemId).eq("type", "sow")
      .in("status", ["open", "snoozed", "completed"]).gte("due_date", v.today).order("id").range(lo, hi)),
  ]);
  if (layout.error || fields.error || fieldTasks.error) throw new Error("Field space unavailable");
  return { ...base, fields: fields.data as SowState["fields"], fieldTasks: fieldTasks.data,
    layout: layout.data?.value ?? null, trayTasks: [], batches: [] };
}

export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  const preview = previewOnly();
  if (!request.headers.get("content-type")?.startsWith("application/json")) return problem("Send a JSON plan.");
  const body = await request.json().catch(() => null);
  if (!body || !["review", preview ? "simulate" : "approve"].includes(body.action))
    return problem("Choose the action available on this deployment.", 403);
  const review = body.action === "review";
  if (!review && (body.confirmed !== true || typeof body.person !== "string" || !body.revision))
    return problem("Review the plan, select a person and confirm all the dates first.");
  try {
    const actor = auth.user.id;
    const v = parseSowing(body.plan, todayPacific());
    const db = createAdminClient(actor);
    const farm = await db.from("farms").select("id").single();
    if (farm.error || !farm.data?.id) throw new Error("Unknown farm");
    const farmId = farm.data.id;
    const [state, roster] = await Promise.all([readState(db, farmId, v), listTaskPeople(db)]);
    const people = roster.filter(p => v.method !== "trays" || p.role === "admin").sort((a, b) =>
      a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    if (!people.length) throw new ScheduleProblem("No eligible team members found. Check the active team.");
    const person = review ? actor : body.person;
    if (!review && !people.some(p => p.id === person)) return problem(stale, 409);
    const result = buildSchedule(v, state, { actor, farmId, preview, person, id: randomUUID });
    // Bind the viewed dates, actions, roster and space to this manager and
    // deployment. Newly generated planting IDs never affect this comparison.
    const revision = createHash("sha256").update(JSON.stringify([actor, farmId, preview, v, state, people, result.review])).digest("hex");
    if (review) return NextResponse.json({ ...result.review, people, preview, revision });
    if (revision !== body.revision) return problem(stale, 409);
    const counts = { plantings: result.plantings.length, tasks: result.tasks.length };
    if (preview) return NextResponse.json({ simulated: true, ...counts });

    // The generated database types predate this service-only RPC.
    const rpc = db.rpc.bind(db) as unknown as (
      fn: "approve_sowing_plan_v1" | "approve_sowing_plan_v2", args: { p_plan: Record<string, unknown> }
    ) => PromiseLike<{ data: boolean | null; error: { code?: string } | null }>;
    const fn = v.startsPerSowing === undefined ? "approve_sowing_plan_v1" : "approve_sowing_plan_v2";
    const saved = await rpc(fn, { p_plan: {
      farm: farmId, actor, person, today: v.today, trays: v.method === "trays",
      // Keep the v1 snapshot compatible with existing installations. Schedule
      // review includes starts_on, and migration 132 checks the window under lock.
      snapshot: { ...state,
        fieldTasks: state.fieldTasks?.map(({id,due_date}) => ({id,due_date})),
        trayTasks: state.trayTasks.map(({id,due_date,microgreen_crop_id}) => ({id,due_date,microgreen_crop_id})),
      }, plantings: result.plantings, tasks: result.tasks,
    } });
    if (fn === "approve_sowing_plan_v2" && saved.error?.code === "PGRST202")
      return problem("Saving plant counts is not available yet. Keep a draft and try again after the database update.", 503);
    if (saved.error) throw new Error("Could not verify save");
    if (saved.data !== true) return problem(stale, 409);
    return NextResponse.json({ simulated: false, ...counts });
  } catch (e) {
    if (e instanceof ScheduleProblem) return problem(e.message, 409);
    return problem("Could not verify the schedule. Check the calendar and tasks before trying again.", 503);
  }
}
