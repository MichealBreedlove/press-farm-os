import { seedLogAmount } from "@/lib/planting-calendar/seed-log-amount";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sanitizePlantingInput } from "@/lib/planting-calendar";
import { loadPlantingSeedLogs, retirePlantingTasks, syncPlantingTasks, syncSeedLog } from "@/lib/planting-calendar/server";
import { resolveAssignees } from "@/lib/tasks/people";
import type { Database } from "@/types/database";

type RowUpdate = Database["public"]["Tables"]["plantings"]["Update"];

/**
 * PATCH /api/plantings/[id] — change any of a planting's fields (known columns only).
 *
 * Its tasks follow: a moved date moves the task, a step marked done finishes
 * it, turning `tasks_on` off retires them (`syncPlantingTasks`). A planting
 * with a seed lot picked that goes from planned to sown takes its seed off
 * the lot (`syncSeedLog`; `seed_used` in the body is the amount, in the lot's
 * unit). Returns `{ data, tasks, tasksError, notice, seedLog }` — `notice`
 * is set when something the save should have done alongside could not be
 * done; `seedLog` (only when the status changed and a lot is picked) is the
 * planting's entry in the seed log, or null.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const { values, error: invalid } = sanitizePlantingInput(body, { partial: true });
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  if (Object.keys(values).length === 0) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  // Only an omitted amount requests automatic calculation. Reject an invalid
  // explicit value before the planting can be marked sown.
  const raw = body?.seed_used;
  const seedUsed = typeof raw === "number" || typeof raw === "string" ? seedLogAmount(Number(raw)) : null;
  if (raw !== undefined && seedUsed === null)
    return NextResponse.json({ error: "Check the amount used. It must be positive when rounded to two decimals." }, { status: 400 });

  const admin = createAdminClient();
  if ("task_assignee_ids" in values) {
    const people = await resolveAssignees(admin, values.task_assignee_ids);
    if (!people.ok) return NextResponse.json({ error: "Pick people from the list for its tasks." }, { status: 400 });
  }
  // Only a change of status can mark a sowing done or undo it. The status is
  // copied out before the update so nothing later can change what "before" was.
  const before = "status" in values ? (await admin.from("plantings").select("status").eq("id", id).maybeSingle()).data : null;
  const statusChange = before ? { from: before.status ?? null } : null;
  const { data, error } = await admin
    .from("plantings")
    .update(values as RowUpdate)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const notice = statusChange
    ? await syncSeedLog(admin, statusChange.from, data, seedUsed)
    : null;
  const sync = await syncPlantingTasks(admin, data.farm_id, [data.id], auth.user.id);
  // When the status changed, say what the seed log now holds for this planting (null = nothing).
  const seedLog = statusChange && data.seed_id ? ((await loadPlantingSeedLogs(admin, data.id))[0] ?? null) : undefined;
  return NextResponse.json({ data, tasks: sync.tasks, tasksError: sync.error, notice, seedLog });
}

/** DELETE /api/plantings/[id] — remove a planting. The open tasks the calendar made for it leave the task list. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data: harvests, error: readError } = await admin.from("planting_harvests").select("id").eq("planting_id", id).limit(1);
  if (readError || !harvests) return NextResponse.json({ error: "Could not verify harvest history. Try again." }, { status: 503 });
  if (harvests.length) return NextResponse.json({ error: "This planting has harvest records. Mark it terminated to retain them." }, { status: 409 });
  // The database retires tasks with the deletion. Reconcile any remaining
  // linked tasks only after a successful delete.
  const { error } = await admin.from("plantings").delete().eq("id", id);
  if (!error) await retirePlantingTasks(admin, id);
  if (error?.code === "23503") return NextResponse.json({ error: "This planting has linked history. Mark it terminated instead." }, { status: 409 });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
