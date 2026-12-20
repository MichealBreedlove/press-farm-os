import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data: batch } = await admin
    .from("microgreen_batches")
    .select("*, crop:microgreen_crops(*)")
    .eq("id", (await params).id)
    .maybeSingle();
  if (!batch) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: trays } = await admin
    .from("microgreen_trays")
    .select("*")
    .eq("batch_id", (await params).id)
    .order("tray_label");

  return NextResponse.json({ batch, trays: trays ?? [] });
}
