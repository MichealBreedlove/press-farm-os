import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { UNIT_TYPES } from "@/lib/constants";
import { sanitizeHarvestInput } from "@/lib/planting-calendar";
import { HARVEST_SELECT, toHarvestRecord } from "@/lib/planting-calendar/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { ADJUSTED_MEASUREMENT, MEASURED_PICK } from "@/lib/yield-capture/measurement";

const UNITS = UNIT_TYPES.map((u) => u.value as string);
type Params = { params: Promise<{ id: string; harvestId: string }> };

/**
 * PATCH /api/plantings/[id]/harvests/[harvestId] — correct a recorded harvest
 * (amount, unit, day, note). A record that came from the pick list can be
 * corrected too: the pick list knows what was ordered, not what the row gave.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id, harvestId } = await params;
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const { values, error: invalid } = sanitizeHarvestInput(body, { units: UNITS, today: todayPacific(), partial: true });
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  if (Object.keys(values).length === 0) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });

  const admin = createAdminClient();
  const { data: prior, error: readError } = await admin.from("planting_harvests")
    .select("source,notes,updated_at").eq("id", harvestId).eq("planting_id", id).maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
  if (!prior) return NextResponse.json({ error: "That harvest record is gone." }, { status: 404 });
  if (body?.version !== undefined && prior.updated_at !== body.version)
    return NextResponse.json({ error: "That harvest record changed. Refresh and check the new measurement." }, { status: 409 });
  // A measured pick stays measured, but calendar corrections belong to the
  // manager. Keep all custom notes and explicit requests to clear a note.
  const note = values.notes === undefined ? prior.notes : values.notes;
  if (prior.source === "pick" && note === MEASURED_PICK) values.notes = ADJUSTED_MEASUREMENT;
  const { data, error } = await admin
    .from("planting_harvests")
    .update(values)
    .eq("id", harvestId)
    .eq("planting_id", id)
    .eq("updated_at", prior.updated_at)
    .select(HARVEST_SELECT)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "That harvest record changed. Refresh and try again." }, { status: 409 });
  return NextResponse.json({ data: toHarvestRecord(data) });
}

/** DELETE /api/plantings/[id]/harvests/[harvestId] — remove a recorded harvest. */
export async function DELETE(_request: Request, { params }: Params) {
  const { id, harvestId } = await params;
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { error } = await admin.from("planting_harvests").delete().eq("id", harvestId).eq("planting_id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
