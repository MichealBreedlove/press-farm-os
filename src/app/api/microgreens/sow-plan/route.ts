import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadSowPlanInput } from "@/lib/microgreens/plan-input";
import { createClient } from "@/lib/supabase/server";
import { computeSowPlan } from "@/lib/microgreens/sowPlan";


export const revalidate = 60; // 60s cache

export async function GET(_req: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  try {
    const input = await loadSowPlanInput(admin, new Date());
    return NextResponse.json({ plan: computeSowPlan(input) });
  } catch {
    return NextResponse.json({ error: "Could not load the full sowing plan. Please retry." }, { status: 503 });
  }
}
