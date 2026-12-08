import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { UNIT_TYPES } from "@/lib/constants";
import { sanitizeHarvestInput } from "@/lib/planting-calendar";
import { HARVEST_SELECT, toHarvestRecord } from "@/lib/planting-calendar/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";

const UNITS = UNIT_TYPES.map((u) => u.value as string);

/**
 * POST /api/plantings/[id]/harvests — record a harvest on a planting by hand
 * `{ harvested_on, quantity, unit, notes? }`. Picks ticked on the pick list
 * record themselves; this is for what was picked outside an order. It changes
 * nothing else: not the planting's dates or status, and no dollar figure.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const { values, error: invalid } = sanitizeHarvestInput(body, { units: UNITS, today: todayPacific() });
  if (invalid || values.quantity === undefined || !values.unit || !values.harvested_on) {
    return NextResponse.json({ error: invalid ?? "Harvest details are missing." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: planting } = await admin.from("plantings").select("id, farm_id").eq("id", id).maybeSingle();
  if (!planting) return NextResponse.json({ error: "That planting is no longer on the calendar." }, { status: 404 });

  const { data, error } = await admin
    .from("planting_harvests")
    .insert({
      farm_id: planting.farm_id,
      planting_id: planting.id,
      harvested_on: values.harvested_on,
      quantity: values.quantity,
      unit: values.unit,
      notes: values.notes ?? null,
      source: "manual",
      created_by: auth.user.id,
    })
    .select(HARVEST_SELECT)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data: toHarvestRecord(data) }, { status: 201 });
}
