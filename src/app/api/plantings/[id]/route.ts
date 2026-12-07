import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sanitizePlantingInput } from "@/lib/planting-calendar";
import { retirePlantingTasks, syncPlantingTasks } from "@/lib/planting-calendar/server";
import { resolveAssignees } from "@/lib/tasks/people";
import type { Database } from "@/types/database";

type RowUpdate = Database["public"]["Tables"]["plantings"]["Update"];

/**
 * PATCH /api/plantings/[id] — change any of a planting's fields (known columns only).
 *
 * Its tasks follow: a moved date moves the task, a step marked done finishes
 * it, turning `tasks_on` off retires them (`syncPlantingTasks`). Returns
 * `{ data, tasks, tasksError }`.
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

  const admin = createAdminClient();
  if ("task_assignee_ids" in values) {
    const people = await resolveAssignees(admin, values.task_assignee_ids);
    if (!people.ok) return NextResponse.json({ error: "Pick people from the list for its tasks." }, { status: 400 });
  }
  const { data, error } = await admin
    .from("plantings")
    .update(values as RowUpdate)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const sync = await syncPlantingTasks(admin, data.farm_id, [data.id], auth.user.id);
  return NextResponse.json({ data, tasks: sync.tasks, tasksError: sync.error });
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
  await retirePlantingTasks(admin, id);
  const { error } = await admin.from("plantings").delete().eq("id", id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
