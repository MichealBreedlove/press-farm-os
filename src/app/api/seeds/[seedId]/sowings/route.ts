import { seedLogAmount } from "@/lib/planting-calendar/seed-log-amount";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";

type Params = Promise<{ seedId: string }>;

/**
 * POST /api/seeds/[seedId]/sowings
 * Body: { amount_used, planting_id?, sown_on?, notes? }
 */
export async function POST(request: Request, { params }: { params: Params }) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;

  const { seedId } = await params;
  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const raw = body?.amount_used;
  const amount = typeof raw === "number" || typeof raw === "string" ? seedLogAmount(Number(raw)) : null;
  if (amount === null) {
    return NextResponse.json({ error: "Enter a positive seed amount that can be recorded to two decimal places." }, { status: 400 });
  }

  const admin = createAdminClient();

  // Verify seed exists
  const { data: seed } = await (admin as any).from("seeds").select("id").eq("id", seedId).single();
  if (!seed) return NextResponse.json({ error: "Seed not found" }, { status: 404 });

  // Verify planting if provided
  let planting_id: string | null = null;
  if (body.planting_id) {
    const { data: p } = await (admin as any)
      .from("plantings").select("id").eq("id", body.planting_id).single();
    if (!p) return NextResponse.json({ error: "planting_id does not match any planting" }, { status: 400 });
    planting_id = String(body.planting_id);
  }

  const { data: sowing, error } = await (admin as any)
    .from("seed_sowings")
    .insert({
      seed_id: seedId,
      planting_id,
      amount_used: amount,
      sown_on: body.sown_on ? String(body.sown_on) : todayPacific(),
      notes: body.notes ? String(body.notes).trim() : null,
    })
    .select("*, planting:plantings(id, crop_name, variety, sow_date)")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ sowing }, { status: 201 });
}
