import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/types";
import { sendOrderConfirmedEmail } from "@/lib/email";
import { recordOrderAudit } from "@/lib/order-audit";
import { materializeDeliveryItems } from "@/lib/materialize-deliveries";

/**
 * PATCH /api/orders/[orderId] — Update order status (admin only)
 *
 * Body: { status: OrderStatus }
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const supabase = await createClient();
  const { orderId } = await params;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Verify admin (full_name doubles as the audit actor snapshot below)
  const { data: profileRaw } = await (supabase as any)
    .from("profiles")
    .select("role, full_name, is_active")
    .eq("id", user.id)
    .single();
  if (!profileRaw || profileRaw.role !== "admin" || !profileRaw.is_active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { status: OrderStatus };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { status } = body;
  const validStatuses: OrderStatus[] = ["draft", "submitted", "in_progress", "fulfilled", "cancelled"];
  if (!status || !validStatuses.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const adminClient = createAdminClient(user.id);

  // Load the order first: the fulfilled path has work to do BEFORE the
  // status flips, and every path needs delivery_date / chef_id / restaurant_id.
  const { data: existing, error: loadErr } = await adminClient
    .from("orders")
    .select("id, restaurant_id, delivery_date, chef_id, status")
    .eq("id", orderId)
    .maybeSingle();
  if (loadErr) {
    console.error("Order load error:", loadErr);
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  let deliveryItemsCreated = 0;
  let warning: string | undefined;

  if (status === "fulfilled") {
    if (existing.status === "fulfilled") return NextResponse.json({ data: existing, error: null, deliveryItemsCreated: 0 });
    if (existing.status !== "in_progress") return NextResponse.json({ error: "Start picking before completing this order." }, { status: 409 });
    const { data: unresolved, error: checkError } = await adminClient.from("order_items")
      .select("id").eq("order_id", orderId).is("picked_at", null).is("received_at", null)
      .not("is_shorted", "is", true).limit(1);
    if (checkError || !unresolved) return NextResponse.json({ error: "Could not verify the harvest list. Please retry." }, { status: 503 });
    if (unresolved.length) return NextResponse.json({ error: "Pick each remaining item or record a shortage first." }, { status: 409 });
    // Write the financial paper trail FIRST. Marking an order fulfilled means
    // it was (or will be) delivered, so the deliveries + delivery_items rows
    // the finance reports read must exist — regardless of whether admin
    // closed the day via the Send to Receiver bar (which also materializes)
    // or this per-order button. The order is still in_progress in the DB at
    // this point, so it's passed as assumeFulfilled; if the write fails the
    // status stays put and the admin sees an error instead of a green
    // button over an invisible delivery (review §1.4 — the Jul–Aug 2026
    // gap was exactly this, backfilled by migration 076).
    const mat = await materializeDeliveryItems(adminClient, existing.delivery_date, {
      assumeFulfilledOrderIds: [orderId],
    });
    if (mat.conflict) {
      return NextResponse.json({ error: "Picked quantities exceed an existing delivery log. Update the affected delivery quantities or record a shortage before trying again." }, { status: 409 });
    }
    if (mat.failed) {
      console.error(`[orders PATCH] delivery materialization failed for ${orderId}:`, mat.error);
      return NextResponse.json(
        { error: "Could not record the delivery for this order, so it was NOT marked fulfilled. Try again." },
        { status: 500 },
      );
    }
    deliveryItemsCreated = mat.created;
    warning = mat.warning;

    // Auto-fill quantity_fulfilled on any line item that wasn't explicitly
    // marked short. Without this, items that admin never tapped stay at NULL
    // and the receiver email computes them as "pending" — even though the
    // chef will receive the full ordered quantity.
    //
    // Group lines by their requested quantity so we issue ~5 batched UPDATEs
    // instead of one per line (most orders have a small set of distinct qtys).
    const { data: openLines, error: openError } = await (adminClient as any)
      .from("order_items")
      .select("id, quantity_requested")
      .eq("order_id", orderId)
      .eq("is_shorted", false)
      .is("quantity_fulfilled", null);
    if (openError || !openLines) return NextResponse.json({ error: "Could not verify fulfillment quantities." }, { status: 503 });
    const lines = (openLines ?? []) as Array<{ id: string; quantity_requested: number }>;
    if (lines.length > 0) {
      const byQty = new Map<number, string[]>();
      for (const line of lines) {
        const arr = byQty.get(line.quantity_requested) ?? [];
        arr.push(line.id);
        byQty.set(line.quantity_requested, arr);
      }
      const writes = await Promise.all(
        Array.from(byQty.entries()).map(([qty, ids]) =>
          (adminClient as any)
            .from("order_items")
            .update({ quantity_fulfilled: qty })
            .in("id", ids).is("quantity_fulfilled", null).eq("is_shorted", false).or("picked_at.not.is.null,received_at.not.is.null").select("id"),
        ),
      );
      if (writes.some(r => r.error) || writes.reduce((n,r) => n + (r.data?.length ?? 0), 0) !== lines.length) {
        return NextResponse.json({ error: "The harvest changed. Refresh and review the order." }, { status: 409 });
      }
    }
  }

  const { data: order, error } = await (adminClient.from("orders") as any)
    .update({ status }).eq("status", existing.status)
    .eq("id", orderId)
    .select()
    .single();

  if (error || !order) {
    console.error("Order update error:", error);
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }

  // When status changes to 'fulfilled', send confirmation email to the chef
  if (status === "fulfilled") {
    try {
      // Fetch order with order_items, restaurant, chef profile, and item details
      // (Note: items.unit_type, not items.unit — the latter doesn't exist;
      // the previous version returned undefined and the email body had no
      // unit suffix on each line.)
      const { data: fullOrder } = await (adminClient.from("orders") as any)
        .select(`
          delivery_date,
          restaurant:restaurants(name),
          chef:profiles!orders_chef_id_fkey(full_name),
          order_items(
            quantity_requested,
            quantity_fulfilled,
            unit_type,
            is_shorted,
            availability_item:availability_items(
              item:items(name, unit_type)
            )
          )
        `)
        .eq("id", orderId)
        .single();

      if (fullOrder) {
        // Fetch chef's email via admin auth API (bypasses RLS)
        const { data: chefUserData } = await adminClient.auth.admin.getUserById(order.chef_id);
        const chefEmail = chefUserData?.user?.email;

        if (chefEmail) {
          const items = (fullOrder.order_items ?? []).map((oi: any) => {
            const item = oi.availability_item?.item;
            const unit = oi.unit_type?.trim() || String(item?.unit_type ?? "").split(",")[0].trim();
            return {
              itemName: item?.name ?? "Unknown item",
              requestedQty: oi.quantity_requested,
              fulfilledQty: oi.quantity_fulfilled ?? (oi.is_shorted ? 0 : oi.quantity_requested),
              unit,
              isShorted: oi.is_shorted ?? false,
            };
          });

          await sendOrderConfirmedEmail({
            toEmail: chefEmail,
            chefName: fullOrder.chef?.full_name ?? "Chef",
            restaurantName: fullOrder.restaurant?.name ?? "Restaurant",
            deliveryDate: fullOrder.delivery_date,
            items,
          });
        }
      }
    } catch (emailErr) {
      console.error("[EMAIL] Failed to send order confirmed email:", emailErr);
    }
  }

  // Audit trail — non-blocking. Use the specific 'fulfilled'/'cancelled'
  // actions when the order lands in those terminal states; otherwise log a
  // generic 'status_changed' carrying the new status in detail.
  const auditAction =
    status === "fulfilled"
      ? "fulfilled"
      : status === "cancelled"
        ? "cancelled"
        : "status_changed";
  await recordOrderAudit(adminClient, {
    orderId,
    restaurantId: order.restaurant_id,
    deliveryDate: order.delivery_date,
    actorId: user.id,
    actorName: profileRaw.full_name ?? null,
    action: auditAction,
    detail: { status },
  });

  return NextResponse.json({
    data: order,
    error: null,
    deliveryItemsCreated,
    // Legacy key — kept for any client still reading it.
    delivery_items_created: deliveryItemsCreated,
    ...(warning ? { warning } : {}),
  });
}

/**
 * DELETE /api/orders/[orderId] — Delete an order and its items (admin only)
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const supabase = await createClient();
  const { orderId } = await params;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: profileRaw } = await (supabase as any)
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();
  if (!profileRaw || profileRaw.role !== "admin" || !profileRaw.is_active) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const adminClient = createAdminClient(user.id);

  // A single parent delete cascades atomically. The database guard rejects
  // any picked or measured child, rolling the entire operation back.
  const { data: deleted, error } = await (adminClient.from("orders") as any)
    .delete().eq("id", orderId).in("status", ["draft", "submitted", "in_progress", "cancelled"]).select("id");
  if (error || !deleted?.length) {
    if (error) console.error("Order delete error:", error.code);
    return NextResponse.json({ error: "Could not delete this order. Review its harvest and receiving records before removing it." }, { status: 409 });
  }

  return NextResponse.json({ success: true });
}
