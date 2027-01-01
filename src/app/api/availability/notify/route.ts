import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportRows } from "@/lib/reports/complete";
import { formatDeliveryDate } from "@/lib/utils";
import { sendAvailabilityPublishedEmail } from "@/lib/email";

/**
 * POST /api/availability/notify — Send availability email to all chefs
 * Body: { delivery_date: string }
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { delivery_date, retryIds } = await request.json().catch(() => ({}));
  if (retryIds !== undefined && (!Array.isArray(retryIds) || !retryIds.length ||
      retryIds.some((id: unknown) => typeof id !== "string"))) {
    return NextResponse.json({ error: "Invalid retry list." }, { status: 400 });
  }
  const retry = retryIds ? new Set<string>(retryIds) : null;
  if (!delivery_date) {
    return NextResponse.json({ error: "delivery_date required" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: restaurants } = await admin
    .from("restaurants")
    .select("id, name");

  const { data: availItems } = await reportRows((lo, hi) => admin
    .from("availability_items")
    .select("restaurant_id, status")
    .eq("delivery_date", delivery_date)
    .neq("status", "unavailable").order("id").range(lo, hi));

  // Items with seasonal status get called out at the bottom of the email.
  const { data: seasonItems } = await admin
    .from("items")
    .select("name, season_status, season_note")
    .in("season_status", ["ending_soon", "coming_soon"]);

  const endingSoon = (seasonItems ?? []).filter((i: any) => i.season_status === "ending_soon");
  const comingSoon = (seasonItems ?? []).filter((i: any) => i.season_status === "coming_soon");

  const { data: restaurantUsers } = await admin
    .from("restaurant_users")
    .select("user_id, restaurant_id");

  const { data: profiles } = await admin
    .from("profiles")
    .select("id, full_name, role")
    .eq("role", "chef")
    .eq("is_active", true);

  const formattedDate = formatDeliveryDate(delivery_date);
  if (!profiles || !restaurants || !restaurantUsers || !seasonItems) {
    return NextResponse.json({ error: "Could not verify the chef list. No messages sent." }, { status: 503 });
  }
  let emailsSent = 0;
  let skipped = 0;
  const failedIds: string[] = [];

  // Resolve every chef's email in a single paginated pass instead of one
  // admin.getUserById() per chef (the old N+1). Supabase Auth's listUsers
  // paginates; loop until a short page signals the end.
  const emailById = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data: list, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !list?.users) return NextResponse.json({ error: "Could not verify chef addresses." }, { status: 503 });
    const users = list.users;
    for (const u of users) {
      if (u.email) emailById.set(u.id, u.email);
    }
    if (users.length < 200) break;
  }

  for (const chefProfile of profiles ?? []) {
    if (retry && !retry.has(chefProfile.id)) continue;
    const email = emailById.get(chefProfile.id);
    if (!email) { skipped++; continue; }

    const ru = (restaurantUsers ?? []).find((r: any) => r.user_id === chefProfile.id);
    if (!ru) { skipped++; continue; }

    const restaurant = (restaurants ?? []).find((r: any) => r.id === ru.restaurant_id);
    if (!restaurant) { skipped++; continue; }

    const itemCount = (availItems ?? []).filter(
      (ai: any) => ai.restaurant_id === restaurant.id,
    ).length;

    try {
      const result = await sendAvailabilityPublishedEmail({
        toEmail: email,
        chefName: chefProfile.full_name ?? "Chef",
        restaurantName: restaurant.name,
        deliveryDate: formattedDate,
        itemCount,
        seasonal: { endingSoon, comingSoon },
      });
      if (!result.ok || !result.id) failedIds.push(chefProfile.id);
      else emailsSent++;
    } catch (err) {
      failedIds.push(chefProfile.id);
      console.error(`[EMAIL] Failed to send availability-published to ${email}:`, err);
    }
  }

  const failed = failedIds.length;
  const success = failed === 0 && emailsSent > 0;
  return NextResponse.json({
    success, emailsSent, failed, skipped, failedIds,
    ...(!success ? { error: failed ? `${emailsSent} accepted, ${failed} failed, ${skipped} skipped.` : "No eligible chefs to notify." } : {}),
  }, { status: success ? 200 : failed ? 502 : 422 });
}
