import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/api-auth";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { busyMessage, deliveryLocked, lockedMessage, withDeliveryWrite } from "@/lib/delivery-write";

export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireRole(supabase, ["receiver", "admin"]);
  if (!auth.ok) return auth.response;

  let body: { kind?: string; id?: string; received?: boolean };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { kind, id, received } = body;
  if (kind !== "order_item" && kind !== "delivery_item") {
    return NextResponse.json({ error: "kind must be 'order_item' or 'delivery_item'" }, { status: 400 });
  }
  if (!id || typeof id !== "string") return NextResponse.json({ error: "id required" }, { status: 400 });
  if (typeof received !== "boolean") return NextResponse.json({ error: "received must be a boolean" }, { status: 400 });

  const table = kind === "order_item" ? "order_items" : "delivery_items";
  const admin = createAdminClient(auth.user?.id);
  const parentSelect = kind === "order_item"
    ? "id, order:orders(delivery_date,restaurant_id)"
    : "id, delivery:deliveries(delivery_date,restaurant_id,status,closed_at)";
  const lookup = () => (admin as any).from(table).select(parentSelect).eq("id", id).maybeSingle();
  const parentOf = (line: any) => kind === "order_item" ? line?.order : line?.delivery;
  const { data: line, error: lookupError } = await lookup();
  if (lookupError) return NextResponse.json({ error: "Could not load the receiving line" }, { status: 500 });
  const parent = parentOf(line);
  if (!parent?.delivery_date || !parent?.restaurant_id) return NextResponse.json({ error: "Line not found" }, { status: 404 });
  const date = parent.delivery_date;
  const today = todayPacific();
  if (auth.role === "receiver" && (date < addDaysISO(today, -7) || date > addDaysISO(today, 7))) {
    return NextResponse.json({ error: "Line is outside the receiving window" }, { status: 403 });
  }

  // Serialize the check with close-out and existing delivery mutations. Read
  // again under the lock so another worker cannot finalize between lookup and write.
  const response = await withDeliveryWrite(admin, date, async () => {
    const { data: fresh, error: freshError } = await lookup();
    if (freshError) return NextResponse.json({ error: "Could not load the receiving line" }, { status: 500 });
    const current = parentOf(fresh);
    if (!current || current.delivery_date !== date || current.restaurant_id !== parent.restaurant_id) {
      return NextResponse.json({ error: "Line changed. Refresh the receiving list." }, { status: 409 });
    }
    // Ordered lines belong to the same physical kitchen/day delivery as bonus
    // lines. Both must respect sign-off, even when a caller bypasses the UI.
    if (kind === "delivery_item" && deliveryLocked(current)) {
      return NextResponse.json({ error: lockedMessage }, { status: 409 });
    }
    if (kind === "order_item") {
      const { data: deliveries, error } = await admin.from("deliveries").select("status,closed_at")
        .eq("delivery_date", date).eq("restaurant_id", current.restaurant_id);
      if (error) return NextResponse.json({ error: "Could not verify delivery status" }, { status: 500 });
      if ((deliveries ?? []).some(deliveryLocked)) return NextResponse.json({ error: lockedMessage }, { status: 409 });
    }
    const { data: updated, error } = await (admin as any).from(table)
      .update({ received_at: received ? new Date().toISOString() : null }).eq("id", id).select("id");
    if (error) return NextResponse.json({ error: "Could not save the check-in" }, { status: 500 });
    if (updated?.length !== 1) return NextResponse.json({ error: "Line changed. Refresh the receiving list." }, { status: 409 });
    return NextResponse.json({ ok: true, received });
  });
  return response ?? NextResponse.json({ error: busyMessage }, { status: 409 });
}
