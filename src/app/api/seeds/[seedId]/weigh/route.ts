import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";

/** Note on the seed-log line a weigh-in writes. */
const WEIGH_NOTE = "Weighed what is left";

/**
 * POST /api/seeds/[seedId]/weigh — the lot was weighed (or counted):
 * `{ on_hand }` is what is left, in the lot's own unit. The difference from
 * what the site thought was there is written as ONE line in the seed log, so
 * on-hand becomes the weighed amount and the history shows the correction.
 * More than expected is recorded too (a negative line). Admin only.
 */
export async function POST(request: Request, { params }: { params: Promise<{ seedId: string }> }) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { seedId } = await params;
  const body = (await request.json().catch(() => null)) as { on_hand?: unknown } | null;
  const left = typeof body?.on_hand === "number" ? body.on_hand : Number(body?.on_hand);
  if (body?.on_hand === "" || body?.on_hand == null || !Number.isFinite(left) || left < 0 || left > 1_000_000) {
    return NextResponse.json({ error: "Enter what is left, zero or more." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: lot } = await admin.from("seeds_with_on_hand").select("id, on_hand, quantity_unit").eq("id", seedId).maybeSingle();
  if (!lot?.id) return NextResponse.json({ error: "Seed lot not found" }, { status: 404 });

  const before = Number(lot.on_hand) || 0;
  const difference = Math.round((before - left) * 100) / 100;
  if (difference === 0) return NextResponse.json({ ok: true, on_hand: left, changed: false });

  const { error } = await admin.from("seed_sowings").insert({
    seed_id: seedId,
    planting_id: null,
    amount_used: difference,
    sown_on: todayPacific(),
    notes: `${WEIGH_NOTE}: ${left} ${lot.quantity_unit ?? ""} (the site had ${Math.round(before * 100) / 100}).`.replace(/\s+\(/, " ("),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, on_hand: left, changed: true });
}
