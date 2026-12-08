import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { plantingRowsFromBatch, plantingRowsFromBody } from "@/lib/planting-calendar";
import { syncPlantingTasks } from "@/lib/planting-calendar/server";
import { resolveAssignees } from "@/lib/tasks/people";
import { todayPacific } from "@/lib/utils";
import type { Database } from "@/types/database";

type RowInsert = Database["public"]["Tables"]["plantings"]["Insert"];

export async function GET(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const season = url.searchParams.get("season") ?? new Date().getFullYear().toString();

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("plantings")
    .select("*, items(name, image_url, category, unit_type)")
    .eq("season", parseInt(season))
    .order("crop_name");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

/**
 * POST /api/plantings — add a planting, or several at once.
 *
 * The body is cleaned by `plantingRowsFromBody` (known columns only). With
 * `repeat: { everyDays, count }` it becomes that many sowings spaced apart,
 * inserted together. With `plantings: [...]` it is a list of plantings added
 * in one go (a season copied forward), all or none. A planting saved with
 * `tasks_on` then gets its sow / transplant / pull-out on the task list
 * (`syncPlantingTasks`). Returns
 * `{ data: rows[], tasks, tasksError }` — `tasksError` is set when the
 * plantings saved but their tasks did not.
 *
 * `farm_id` is looked up here, never taken from the client. (Until
 * 2026-12-05 the column whitelist dropped the client's `farm_id` and nothing
 * replaced it, so every insert failed the NOT NULL check and the form's Save
 * silently did nothing — the table stayed empty.)
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const opts = { fallbackYear: Number(todayPacific().slice(0, 4)) };
  const list = (body as { plantings?: unknown } | null)?.plantings;
  const { rows, error: invalid } = list !== undefined ? plantingRowsFromBatch(list, opts) : plantingRowsFromBody(body, opts);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

  const admin = createAdminClient();
  const picked = rows.flatMap((row) => (Array.isArray(row.task_assignee_ids) ? row.task_assignee_ids : []));
  const people = await resolveAssignees(admin, picked.length > 0 ? picked : null);
  if (!people.ok) return NextResponse.json({ error: "Pick people from the list for its tasks." }, { status: 400 });

  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) return NextResponse.json({ error: "No farm is set up." }, { status: 500 });

  const { data, error } = await admin
    .from("plantings")
    .insert(rows.map((row) => ({ ...row, farm_id: farmId })) as RowInsert[])
    .select();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const sync = await syncPlantingTasks(admin, farmId, (data ?? []).map((row) => row.id), auth.user.id);
  return NextResponse.json({ data, tasks: sync.tasks, tasksError: sync.error });
}
