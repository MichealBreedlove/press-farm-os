import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReceiverBlocks, sendReceiverNotice } from "@/lib/receiver-notify";
import { FARM_TIMEZONE } from "@/lib/utils";
import { requireCronSecret } from "@/lib/api-auth";

export const maxDuration = 30;

/**
 * GET /api/cron/receiver-notify
 *
 * Safety-net auto-send for the receiver email. Designed to be triggered by
 * Vercel Cron once a day (config in vercel.json). Behaviour:
 *
 *   1. Compute "today" in America/Los_Angeles (the farm's local TZ)
 *   2. Bail if today isn't a delivery_date (Mon/Thu/Sat normally)
 *   3. Bail if a notify already happened today (admin already tapped
 *      "Finish & Send" — don't double-send)
 *   4. Otherwise send the receiver-daily email to every active receiver,
 *      reflecting whatever shortages/extras have been logged so far,
 *      and write a row to receiver_notify_log
 *
 * This is intentionally idempotent — running it twice in the same day is
 * a no-op the second time.
 *
 * Auth: validates Vercel's CRON_SECRET via Authorization header. Set
 * CRON_SECRET in Vercel env vars; Vercel cron will pass it automatically.
 */
export async function GET(request: Request) {
  // Auth gate — Bearer ${CRON_SECRET}. Fail-closed in production: a missing
  // CRON_SECRET in a deployed environment is treated as a misconfiguration,
  // not as "anyone can fire this." Local dev is the only place where unset
  // CRON_SECRET allows access (so npm run dev curl-tests still work).
  const denied = requireCronSecret(request);
  if (denied) return denied;

  // Today's date in America/Los_Angeles — the farm's TZ. Using
  // toLocaleDateString with the timezone option keeps DST changes correct.
  const todayLA = new Date().toLocaleDateString("en-CA", {
    timeZone: FARM_TIMEZONE,
  }); // "en-CA" yields YYYY-MM-DD

  const admin = createAdminClient();

  // 1. Is today a delivery date?
  const { data: deliveryDateRow, error:dateError } = await admin
    .from("delivery_dates")
    .select("date")
    .eq("date", todayLA)
    .maybeSingle();
  if (dateError) return NextResponse.json({error:"Delivery date unavailable."},{status:503});
  if (!deliveryDateRow) {
    return NextResponse.json({
      ok: true,
      action: "skipped",
      reason: "not a delivery date",
      date: todayLA,
    });
  }

  // 2. Already notified today?
  const { count: existingNotifyCount, error:logError } = await admin
    .from("receiver_notify_log")
    .select("id", { count: "exact", head: true })
    .eq("delivery_date", todayLA)
    .gt("succeeded_count", 0);
  if (logError || existingNotifyCount == null) return NextResponse.json({error:"Notice history unavailable."},{status:503});
  if (existingNotifyCount > 0) {
    return NextResponse.json({
      ok: true,
      action: "skipped",
      reason: "already notified",
      date: todayLA,
    });
  }

  // 3. Build blocks; bail if there's nothing to send
  const blocks = await buildReceiverBlocks(todayLA).catch(()=>null);
  if (!blocks) return NextResponse.json({error:"Receiving list unavailable."},{status:503});
  if (blocks.length === 0) {
    return NextResponse.json({
      ok: true,
      action: "skipped",
      reason: "no orders or deliveries",
      date: todayLA,
    });
  }

  // Resolve the sender before sending so the notice can be recorded.
  const { data: anyAdmin, error:adminError } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "admin")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (adminError || !anyAdmin) return NextResponse.json({error:"No verified sender."},{status:503});
  const notice = await sendReceiverNotice(todayLA,blocks,anyAdmin.id,0,true);
  if (!notice.ok) return NextResponse.json({ok:false,error:notice.error},{status:notice.status});
  return NextResponse.json({
    ok:true, action:"sent", date:todayLA, sent_to:notice.succeeded,
    succeeded:notice.succeeded, failed:notice.failed, warning:notice.warning,
  });
}
