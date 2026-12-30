import { NextResponse } from "next/server";
import { previewOnly } from "@/lib/operations/preview";
import { parseGreenhouseRacks } from "@/lib/planting-calendar/greenhouse";
import { savePlanningSetting } from "@/lib/operations/planning-setting-server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const SETTINGS_KEYS = new Set([
  // Settings → Email Settings
  "email_admin",
  "email_order_notifications",
  "email_availability_updates",
  "email_receiver",
  "email_labor_report",
  "email_partner_report",
  "email_partner_name",
  "weekly_digest_recipients",
  // /admin/weekly-update
  "weekly_update_general_note",
  "weekly_update_recipients",
  "weekly_update_draft",
  "weekly_update_postponed_week",
  "weekly_update_send_after",
  // Planting Calendar — first / last frost, written MM-DD (read by frostFromSettings)
  "frost_first",
  "frost_last",
  // Planting Calendar — rows per quadrant and row length, JSON (read by parseFieldLayout)
  "field_layout",
  // Planting Calendar — the greenhouse racks, JSON (read by parseGreenhouseRacks)
  "greenhouse_racks",
  // Meeting Documents — words for crops kept off the printouts (read by loadLeaveOff)
  "print_leave_off",
]);

export async function GET() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data } = await admin.from("farm_settings").select("key, value").in("key", Array.from(SETTINGS_KEYS));
  const settings: Record<string, string | null> = {};
  for (const row of data ?? []) settings[row.key] = row.value;
  return NextResponse.json({ data: settings });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  let body: { settings?: Record<string, string>; previousRacks?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const settings = body?.settings;
  if (!settings || typeof settings !== "object") {
    return NextResponse.json({ error: "settings object required" }, { status: 400 });
  }

  if (Object.hasOwn(settings, "greenhouse_racks")) {
    if (previewOnly()) return NextResponse.json({error:"Rack changes are disabled in preview."},{status:403});
    const origin=request.headers.get("origin");
    if (origin && origin!==new URL(request.url).origin)
      return NextResponse.json({error:"Reload before saving."},{status:403});
    const raw=settings.greenhouse_racks;
    const racks=typeof raw==="string" && raw.length<=5000 ? parseGreenhouseRacks(raw) : [];
    if (Object.keys(settings).length!==1 || !racks.length || racks.some(r=>!r.shelves) || !Array.isArray(body.previousRacks))
      return NextResponse.json({error:"Verify the rack measurements."},{status:400});
    const db=createAdminClient(auth.user.id);
    const farm=await db.from("farms").select("id").single();
    if (farm.error || !farm.data?.id) return NextResponse.json({error:"Check the farm before saving."},{status:403});
    try {
      const ok=await savePlanningSetting(db,farm.data.id,"greenhouse_racks",
        body.previousRacks,
        racks.map(({shelves,dark,trays,use})=>({shelves,dark,trays,...(use && {use})})));
      return ok ? NextResponse.json({success:true}) :
        NextResponse.json({error:"The rack list changed. Reload before editing it again."},{status:409});
    } catch {
      return NextResponse.json({error:"Reload and verify the racks before retrying."},{status:503});
    }
  }

  // Single-tenant: resolve the farm server-side instead of trusting the body.
  const admin = createAdminClient();
  const { data: farm } = await admin.from("farms").select("id").limit(1).maybeSingle();
  if (!farm?.id) return NextResponse.json({ error: "Farm not seeded" }, { status: 500 });

  // Only the keys the Settings + Weekly Update pages edit. The cron STAMPS
  // (`*_last_sent_week`, `weekly_update_alert_sent_week`) are written by the
  // send routes themselves and are deliberately not settable from here.
  const unknown = Object.keys(settings).filter((k) => !SETTINGS_KEYS.has(k));
  if (unknown.length > 0) {
    return NextResponse.json({ error: `Unknown setting: ${unknown[0]}` }, { status: 400 });
  }

  for (const [key, value] of Object.entries(settings)) {
    const { error } = await admin.from("farm_settings").upsert(
      { farm_id: farm.id, key, value: typeof value === "string" && value ? value.slice(0, 5000) : null },
      { onConflict: "farm_id,key" },
    );
    if (error) {
      console.error("[settings] upsert failed:", key, error);
      return NextResponse.json({ error: `Could not save ${key}` }, { status: 500 });
    }
  }

  return NextResponse.json({ success: true });
}
