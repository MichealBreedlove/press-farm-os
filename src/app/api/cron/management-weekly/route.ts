import { requireCronSecret } from "@/lib/api-auth";
import { previewOnly } from "@/lib/operations/preview";
import { weeklyPair } from "@/lib/reports/weekly-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (previewOnly() || !process.env.CRON_SECRET) return new Response(null, { status: 403 });
  const denied = requireCronSecret(request);
  if (denied) return denied;
  try {
    await weeklyPair(createAdminClient(), todayPacific(), undefined, "archive");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Weekly archive incomplete" }, { status: 503 });
  }
}
