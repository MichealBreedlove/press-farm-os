import { NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/api-auth";
import { autoCompleteHarvestLists } from "@/lib/harvest-autocomplete-server";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/harvest-autocomplete — every two hours (one vercel.json entry
 * per hour: the Hobby plan runs each entry once a day). Completes harvest
 * lists nobody closed; the rules are in src/lib/harvest-autocomplete.ts.
 */
export async function GET(request: Request) {
  const denied = requireCronSecret(request);
  if (denied) return denied;
  const result = await autoCompleteHarvestLists(createAdminClient());
  console.log("[CRON] harvest-autocomplete", result);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
