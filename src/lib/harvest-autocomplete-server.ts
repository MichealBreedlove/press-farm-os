import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { materializeDeliveryItems } from "@/lib/materialize-deliveries";
import { recordOrderAudit } from "@/lib/order-audit";
import { recordPicks } from "@/lib/planting-calendar/server";
import { autoCompleteSince, harvestDays, type AutoOrder, type HarvestDay } from "@/lib/harvest-autocomplete";
import { todayPacific } from "@/lib/utils";

type Admin = ReturnType<typeof createAdminClient>;

/** The open harvest lists of the last week and where each stands. Null when they could not be read. */
export async function loadHarvestDays(admin: Admin, now = new Date()): Promise<HarvestDay[] | null> {
  const { data, error } = await fetchAllRows<AutoOrder>((lo, hi) =>
    admin.from("orders")
      .select("id, delivery_date, status, order_items(id, picked_at, received_at, is_shorted, updated_at)")
      .in("status", ["submitted", "in_progress"])
      .gte("delivery_date", autoCompleteSince(now)).lte("delivery_date", todayPacific(now))
      .order("delivery_date").order("id").range(lo, hi) as any);
  if (error) {
    console.error("[harvest-autocomplete] orders read failed", error);
    return null;
  }
  return harvestDays(data, now);
}

/**
 * Complete one day the way Mark Fulfilled does: delivery record first, then
 * the lines, then the status. A failed step leaves the orders open and the
 * next run tries again. Chefs are NOT emailed: this can run in the night.
 */
async function completeDay(admin: Admin, day: HarvestDay): Promise<string | null> {
  const mat = await materializeDeliveryItems(admin, day.date, { assumeFulfilledOrderIds: day.orderIds });
  if (mat.failed) return mat.error ?? "delivery record failed";

  if (day.state === "harvest-rest") {
    const { data, error } = await admin.from("order_items").update({ picked_at: new Date().toISOString() })
      .in("order_id", day.orderIds).is("picked_at", null).is("received_at", null).is("dropped_at", null)
      .not("is_shorted", "is", true).select("id");
    if (error) return `marking harvested: ${error.message}`;
    await recordPicks(admin, (data ?? []).map((l) => l.id), true, null, "delivery");
  }

  const { data: open, error: openError } = await admin.from("order_items").select("id, quantity_requested")
    .in("order_id", day.orderIds).not("is_shorted", "is", true).is("quantity_fulfilled", null);
  if (openError) return `amounts read: ${openError.message}`;
  for (const line of open ?? []) {
    const { error } = await admin.from("order_items").update({ quantity_fulfilled: line.quantity_requested })
      .eq("id", line.id).is("quantity_fulfilled", null);
    if (error) return `amounts: ${error.message}`;
  }

  const { data: done, error: statusError } = await admin.from("orders").update({ status: "fulfilled" })
    .in("id", day.orderIds).in("status", ["submitted", "in_progress"]).select("id, restaurant_id, delivery_date");
  if (statusError) return `status: ${statusError.message}`;
  const rest = day.state === "harvest-rest";
  for (const order of done ?? []) {
    await recordOrderAudit(admin, {
      orderId: order.id, restaurantId: order.restaurant_id, deliveryDate: order.delivery_date,
      actorName: rest ? "Automatic, 48 hours with items unchecked" : "Automatic, 12 hours after picking",
      action: "fulfilled",
      detail: { status: "fulfilled", automatic: true, marked_harvested: rest ? day.unchecked : 0 },
    });
  }
  return null;
}

export async function autoCompleteHarvestLists(admin: Admin, now = new Date()) {
  const days = await loadHarvestDays(admin, now);
  if (!days) return { ok: false, completed: [] as string[], failed: [{ date: "", error: "orders read failed" }] };
  const completed: string[] = [];
  const failed: { date: string; error: string }[] = [];
  for (const day of days) {
    if (day.state !== "complete" && day.state !== "harvest-rest") continue;
    const error = await completeDay(admin, day).catch((e) => String(e));
    if (error) {
      console.error(`[harvest-autocomplete] ${day.date}: ${error}`);
      failed.push({ date: day.date, error });
    } else completed.push(day.date);
  }
  return { ok: failed.length === 0, completed, failed };
}
