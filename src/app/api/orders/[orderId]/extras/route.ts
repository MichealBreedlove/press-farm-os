import { isAddedExtra } from "@/lib/delivery-origin";
import { busyMessage, deliveryLocked, extraLineId, lockedMessage, withDeliveryWrite } from "@/lib/delivery-write";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/api-auth";
import { UNIT_TYPES } from "@/lib/constants";

const VALID_UNITS = new Set(UNIT_TYPES.map((u) => u.value));

/**
 * POST /api/orders/[orderId]/extras
 * Body: { item_id: string, quantity: number, unit: string, unit_price?: number }
 *
 * Adds an "extra" delivery line item — produce that wasn't on the chef's
 * original order but is being delivered anyway. The line goes into the
 * delivery_items table (not order_items); the receiver dashboard + email
 * surfaces it as an EXTRA status pill.
 *
 * The orderId tells us which (delivery_date, restaurant_id) pair to attach
 * the delivery_item to. If a deliveries row doesn't exist for that pair,
 * we create one in 'logged' status.
 *
 * Admin + harvester (the /harvest portal's "add more" flow).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const supabase = await createClient();
  const auth = await requireRole(supabase, ["admin", "harvester"], { requireActive: true });
  if (!auth.ok) return auth.response;

  const { orderId } = await params;
  if (!orderId) return NextResponse.json({ error: "Missing orderId" }, { status: 400 });

  let body: { item_id: string; quantity: number; unit: string; unit_price?: number; bonus_note?: string | null; request_id?: string };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const { item_id, quantity, unit, unit_price, bonus_note, request_id } = body;
  if (request_id !== undefined && (typeof request_id !== "string" ||
      !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(request_id))) {
    return NextResponse.json({ error: "Invalid submission ID" }, { status: 400 });
  }
  if (bonus_note != null && typeof bonus_note !== "string") {
    return NextResponse.json({ error: "Invalid bonus note" }, { status: 400 });
  }
  if (!item_id) return NextResponse.json({ error: "item_id required" }, { status: 400 });
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 10_000) {
    return NextResponse.json({ error: "quantity must be between 0 and 10,000" }, { status: 400 });
  }
  // Only the admin may override the price — a harvester's extra is always
  // priced from the catalog (this writes straight into delivery_items).
  if (unit_price != null) {
    if (auth.role !== "admin") {
      return NextResponse.json({ error: "Only an admin can set a price" }, { status: 403 });
    }
    if (!Number.isFinite(unit_price) || unit_price < 0) {
      return NextResponse.json({ error: "Invalid unit_price" }, { status: 400 });
    }
  }
  if (!unit || !VALID_UNITS.has(unit as any)) {
    return NextResponse.json({ error: "Invalid unit" }, { status: 400 });
  }

  const admin = createAdminClient(auth.user?.id);

  // 1. Resolve the (delivery_date, restaurant_id) from the order
  const { data: order, error: orderErr } = await (admin as any)
    .from("orders")
    .select("id, delivery_date, restaurant_id")
    .eq("id", orderId)
    .single();
  if (orderErr || !order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // 2. Resolve a price — prefer the item's per-unit price, then default_price
  const { data: item } = await (admin as any)
    .from("items")
    .select("id, unit_prices, default_price")
    .eq("id", item_id)
    .single();
  if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });

  let resolvedPrice = unit_price;
  if (resolvedPrice == null) {
    const map = item.unit_prices ?? {};
    if (typeof map[unit] === "number") resolvedPrice = map[unit];
    else if (item.default_price != null) resolvedPrice = Number(item.default_price);
    else resolvedPrice = 0;
  }

  const response = await withDeliveryWrite(admin, order.delivery_date, async () => {
    // 3. Find or create the delivery row for this date+restaurant
    const { data: existingDelivery, error: readError } = await (admin as any)
      .from("deliveries")
      .select("id, status, closed_at")
      .eq("delivery_date", order.delivery_date)
      .eq("restaurant_id", order.restaurant_id)
      .maybeSingle();

    if (readError) return NextResponse.json({ error: "Could not verify delivery" }, { status: 500 });
    if (deliveryLocked(existingDelivery)) return NextResponse.json({ error: lockedMessage }, { status: 409 });
    let deliveryId: string;
    if (existingDelivery) {
      deliveryId = existingDelivery.id;
    } else {
      const { data: newDelivery, error: insErr } = await (admin as any)
        .from("deliveries")
        .insert({
          delivery_date: order.delivery_date,
          restaurant_id: order.restaurant_id,
          status: "logged",
        })
        .select("id")
        .single();
      if (insErr || !newDelivery) {
        return NextResponse.json({ error: "Failed to create delivery row" }, { status: 500 });
      }
      deliveryId = newDelivery.id;
    }

    // 4. Insert the delivery_item — total_value is auto-recomputed via the
    //    update_delivery_total trigger, line_total is a generated column.
    //    is_bonus is set so the line is an explicit, durable "extra" — the
    //    orders page surfaces extras by this flag rather than the old (fragile)
    //    "item isn't on the order" heuristic, which silently hid any bonus of
    //    something the chef had also ordered.
    const id = extraLineId(deliveryId, request_id);
    const { data: line, error: lineErr } = await (admin as any)
      .from("delivery_items")
      .insert({
        id, delivery_id: deliveryId,
        item_id,
        quantity,
        unit,
        unit_price: resolvedPrice,
        is_bonus: true,
        bonus_note: bonus_note?.trim() || null,
      })
      .select("id, quantity, unit, unit_price, line_total")
      .single();

    if (lineErr?.code === "23505" && request_id) {
      // Lost response after a successful write. Confirm the exact submission
      // before treating a primary-key conflict as a successful replay.
      const { data: prior } = await admin.from("delivery_items")
        .select("id, item_id, quantity, unit, unit_price, line_total, bonus_note, is_bonus")
        .eq("delivery_id", deliveryId).eq("id", id).maybeSingle();
      if (prior?.is_bonus && prior.item_id === item_id && prior.unit === unit &&
          Number(prior.quantity) === quantity && (unit_price == null || Number(prior.unit_price) === unit_price) &&
          prior.bonus_note === (bonus_note?.trim() || null)) {
        return NextResponse.json({ delivery_id: deliveryId, line: prior });
      }
      return NextResponse.json({ error: "This submission has already been recorded. Please refresh." }, { status: 409 });
    }

    if (lineErr || !line) {
      return NextResponse.json({ error: lineErr?.message ?? "Failed to add extra" }, { status: 500 });
    }

    return NextResponse.json({ delivery_id: deliveryId, line });
  });
  return response ?? NextResponse.json({ error: busyMessage }, { status: 409 });
}

/**
 * DELETE /api/orders/[orderId]/extras?lineId=...
 * Removes a previously-added extra delivery_item. Useful if admin
 * adds the wrong item or wrong quantity during pick-and-pack.
 *
 * Admin + harvester — harvesters can only remove bonus (extra) lines, so a
 * mistaken tap on /harvest can be undone without exposing real delivery
 * lines to deletion.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const supabase = await createClient();
  const auth = await requireRole(supabase, ["admin", "harvester"], { requireActive: true });
  if (!auth.ok) return auth.response;

  const { orderId } = await params;
  const paramsForLine = new URL(request.url).searchParams;
  const lineId = paramsForLine.get("lineId");
  const expected = paramsForLine.get("version");
  if (!orderId || !lineId) {
    return NextResponse.json({ error: "Missing orderId or lineId" }, { status: 400 });
  }

  const admin = createAdminClient(auth.user?.id);

  // Verify the line belongs to a delivery that matches this order's date+restaurant
  // (defensive check — keeps admins from accidentally deleting cross-tenant lines).
  const { data: order } = await (admin as any)
    .from("orders").select("delivery_date, restaurant_id").eq("id", orderId).single();
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

  const response = await withDeliveryWrite(admin, order.delivery_date, async () => {
    const { data: line } = await (admin as any)
      .from("delivery_items")
      .select("id, is_bonus, field_version, delivery:deliveries(id, delivery_date, restaurant_id, status, closed_at)")
      .eq("id", lineId)
      .single();
    if (!line) return NextResponse.json({ error: "Line not found" }, { status: 404 });

    // A price change to a bonus is not a new delivery. Only explicit additions can be undone here.
    if (!isAddedExtra(line)) {
      return NextResponse.json({ error: "Only extra items can be removed" }, { status: 403 });
    }

    const d = (line as any).delivery;
    if (!d || d.delivery_date !== order.delivery_date || d.restaurant_id !== order.restaurant_id) {
      return NextResponse.json({ error: "Line does not belong to this order's delivery" }, { status: 403 });
    }

    if (deliveryLocked(d)) return NextResponse.json({ error: lockedMessage }, { status: 409 });
    const changed = () => NextResponse.json({
      error: "This extra changed or has already been packed, delivered or received. Refresh the sheet before making a correction.",
    }, { status: 409 });
    if (expected !== null && expected !== (line.field_version ?? "initial")) return changed();

    // A kitchen can pack or receive the line between our read and the delete.
    // Check the original identity, progress and version on the write itself.
    let deletion = (admin as any).from("delivery_items").delete()
      .eq("id", lineId).eq("delivery_id", d.id)
      .is("received_at", null).is("packed_at", null).is("dropped_at", null);
    deletion = line.is_bonus == null ? deletion.is("is_bonus", null) : deletion.eq("is_bonus", line.is_bonus);
    deletion = line.field_version == null
      ? deletion.is("field_version", null)
      : deletion.eq("field_version", line.field_version);
    const { data: deleted, error } = await deletion.select("id").maybeSingle();
    if (error) {
      console.error("[extras] delete failed:", error);
      return NextResponse.json({ error: "Could not remove the extra" }, { status: 500 });
    }

    if (!deleted) return changed();
    return NextResponse.json({ deleted: true });
  });
  return response ?? NextResponse.json({ error: busyMessage }, { status: 409 });
}
