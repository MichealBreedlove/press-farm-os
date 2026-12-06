import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { plantingRowsFromBody } from "@/lib/planting-calendar";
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
 * inserted together. Returns `{ data: rows[] }`.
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
  const { rows, error: invalid } = plantingRowsFromBody(body, {
    fallbackYear: Number(todayPacific().slice(0, 4)),
  });
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

  const admin = createAdminClient();
  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) return NextResponse.json({ error: "No farm is set up." }, { status: 500 });

  const { data, error } = await admin
    .from("plantings")
    .insert(rows.map((row) => ({ ...row, farm_id: farmId })) as RowInsert[])
    .select();

  // NOTE: a former block here auto-inserted into `planting_tasks` — that table
  // was dropped in migration 062 (superseded by farm_tasks), so the insert had
  // been silently failing. Removed. Re-add against farm_tasks if planting-driven
  // task generation is wanted again.
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}
