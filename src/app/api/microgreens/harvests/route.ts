import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(_req: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await (admin as any)
    .from("microgreen_harvests")
    .select("*, tray:microgreen_trays(id, tray_label, batch_id, batch:microgreen_batches(crop:microgreen_crops(name)))")
    .order("harvested_at", { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ harvests: data });
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid harvest" }, { status: 400 });
  // quantity + unit (lg/sm/ea) is the current model; yield_oz accepted as a
  // legacy alias. The DB column is still named yield_oz but holds the quantity.
  const { tray_id, delivery_id, restaurant_id, notes } = body;
  const quantity = body.quantity ?? body.yield_oz;
  const unit = body.unit ?? "oz";
  if (!tray_id || !Number.isFinite(quantity) || quantity <= 0 || !["lg", "sm", "ea", "oz", "gb"].includes(unit)) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const admin = createAdminClient();
  // Lock, check eligibility, insert the cut and finish the tray together.
  // A retry with the same request ID returns the original accepted cut.
  const { data: harvest, error } = await (admin as any).rpc("record_microgreen_cut", {
    p_tray: tray_id, p_quantity: quantity, p_unit: unit, p_delivery: delivery_id ?? null,
    p_restaurant: restaurant_id ?? null, p_notes: notes ?? null, p_request: body.cut_request_id ?? null,
  }).single();
  if (error?.code === "P0002") return NextResponse.json({ error: "Tray not found" }, { status: 404 });
  if (error?.code === "23514" || error?.code === "23505") {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  if (error || !harvest) return NextResponse.json({ error: "Could not confirm this cut. Retry with the same details." }, { status: 503 });
  return NextResponse.json({ harvest }, { status: 201 });
}
