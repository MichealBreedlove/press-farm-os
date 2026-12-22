import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";

// Old tabs have no quantity snapshot or version. Do not let a stale page
// silently mark a larger order complete or reopen a signed delivery.
export async function POST() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  return NextResponse.json({ error: "Refresh the order before checking this item." }, {status:409});
}
