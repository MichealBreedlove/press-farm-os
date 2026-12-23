import { busyMessage, deliveryLocked, lockedMessage, withDeliveryWrite } from "@/lib/delivery-write";
import { previewOnly } from "@/lib/operations/preview";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sendShortageEmail } from "@/lib/email";
import { recordOrderAudit } from "@/lib/order-audit";

/**
 * PATCH /api/orders/[orderId]/shortage — Mark order items as shorted (admin only)
 *
 * Each Save or Clear edits one line. Match quantity and version at write time
 * so a concurrent chef edit, pack or receive cannot be silently overwritten.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  if (previewOnly()) {
    return NextResponse.json({ error: "Shortage edits are only available in production." }, { status: 403 });
  }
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

  let body: {
    items: {
      order_item_id: string;
      expected_quantity: number;
      expected_version: string | null;
      quantity_fulfilled: number;
      shortage_reason: string | null;
      clear?: boolean;
      // Substitution — what was sent in place of this shorted line. All fields
      // optional; pass `replacement: null` (or omit) to leave/clear it.
      replacement?: {
        item_id?: string | null;
        label?: string | null;
        quantity?: number | null;
        unit?: string | null;
      } | null;
    }[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(body?.items) || body.items.length !== 1 || !body.items[0]) {
    return NextResponse.json({ error: "Save one shortage at a time." }, { status: 400 });
  }

  const {
    order_item_id: lineId, expected_quantity: requested, expected_version: version,
    quantity_fulfilled: fulfilled, shortage_reason: reason, clear, replacement,
  } = body.items[0];
  const conflict = () => NextResponse.json(
    { error: "This item changed. Refresh the order and review the latest quantities before saving." },
    { status: 409 },
  );
  // Never equate an old client that omitted the version with an untouched
  // pre-migration line, which explicitly sends a null version.
  if (!Number.isFinite(requested) || requested <= 0 ||
      (version !== null && (typeof version !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(version)))) {
    return conflict();
  }
  if (typeof lineId !== "string" || !lineId || !Number.isFinite(fulfilled) || fulfilled < 0 ||
      (reason != null && typeof reason !== "string") || (clear != null && typeof clear !== "boolean") ||
      (replacement != null && (typeof replacement !== "object" || Array.isArray(replacement))) ||
      (replacement?.label != null && typeof replacement.label !== "string") ||
      (replacement?.unit != null && typeof replacement.unit !== "string") ||
      (replacement?.quantity != null && (!Number.isFinite(replacement.quantity) || replacement.quantity < 0))) {
    return NextResponse.json({ error: "Invalid shortage item data" }, { status: 400 });
  }

  const adminClient = createAdminClient(user.id);
  const { data: order, error: orderError } = await (adminClient.from("orders") as any)
    .select("id, delivery_date, restaurant_id, status")
    .eq("id", orderId)
    .single();
  if (orderError || !order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.status === "fulfilled" || order.status === "cancelled") return conflict();

  const shouldClear = clear || fulfilled >= requested;
  const rawLabel = replacement?.label?.trim() || null;
  const hasReplacement = !shouldClear && Boolean(replacement?.item_id || rawLabel);
  const replacementLabel = hasReplacement ? rawLabel : null;

  // Use the same short lease as receiver sign-off and month finalization.
  // Pick/pack and chef edits use row versions, so also guard the UPDATE itself.
  const result = await withDeliveryWrite(adminClient, order.delivery_date, async () => {
    const { data: delivery, error: deliveryError } = await (adminClient.from("deliveries") as any)
      .select("status, closed_at")
      .eq("delivery_date", order.delivery_date)
      .eq("restaurant_id", order.restaurant_id)
      .maybeSingle();
    if (deliveryError) {
      return NextResponse.json({ error: "Could not verify receiving status. No changes saved." }, { status: 503 });
    }
    if (deliveryLocked(delivery)) return NextResponse.json({ error: lockedMessage }, { status: 409 });

    const update = (adminClient.from("order_items") as any)
      .update({
        is_shorted: !shouldClear,
        quantity_fulfilled: shouldClear ? requested : fulfilled,
        shortage_reason: shouldClear ? null : reason,
        replacement_item_id: hasReplacement ? (replacement?.item_id ?? null) : null,
        replacement_label: replacementLabel,
        replacement_quantity: hasReplacement ? (replacement?.quantity ?? null) : null,
        replacement_unit: hasReplacement ? (replacement?.unit?.trim() || null) : null,
      })
      .eq("id", lineId)
      .eq("order_id", orderId)
      .eq("quantity_requested", requested)
      .is("packed_at", null)
      .is("dropped_at", null)
      .is("received_at", null);
    const guarded = version === null ? update.is("field_version", null) : update.eq("field_version", version);
    const { data, error } = await guarded.select("id").maybeSingle();
    if (error) {
      if (error.message?.includes("HARVEST_STARTED")) return conflict();
      console.error("Shortage update error:", error);
      return NextResponse.json({ error: "Failed to update shortage info" }, { status: 500 });
    }
    return data?.id === lineId ? true as const : conflict();
  });
  if (result === null) return NextResponse.json({ error: busyMessage }, { status: 409 });
  if (result !== true) return result;

  // Fetch updated order with full details (for response + email)
  const { data: updatedOrder, error: fetchError } = await (adminClient.from("orders") as any)
    .select(`
      *,
      delivery_date,
      chef_id,
      restaurant:restaurants(name),
      chef:profiles!orders_chef_id_fkey(full_name),
      order_items(
        id,
        quantity_requested,
        unit_type,
        quantity_fulfilled,
        is_shorted,
        shortage_reason,
        replacement_label,
        replacement_quantity,
        replacement_unit,
        availability_item:availability_items(
          item:items(name, unit_type)
        )
      )
    `)
    .eq("id", orderId)
    .single();

  if (fetchError) {
    return NextResponse.json({ error: "Failed to fetch updated order" }, { status: 500 });
  }

  // Send shortage notice email to the chef — non-blocking, errors do not fail the response
  try {
    const shortedItems = (updatedOrder?.order_items ?? []).filter((oi: any) => oi.is_shorted);

    if (shortedItems.length > 0 && updatedOrder?.chef_id) {
      const { data: chefUserData } = await adminClient.auth.admin.getUserById(updatedOrder.chef_id);
      const chefEmail = chefUserData?.user?.email;

      if (chefEmail) {
        const shortages = shortedItems.map((oi: any) => {
          const item = oi.availability_item?.item;
          // Keep the selected container. Older orders only have the catalog list.
          const unit = String(oi.unit_type ?? "").trim() || String(item?.unit_type ?? "").split(",")[0].trim();
          // Substitution copy for the chef: "Miracle" or "Miracle (2 BU)".
          const replacementLabel = (oi.replacement_label ?? "").trim();
          let replacement: string | null = null;
          if (replacementLabel) {
            const rq = oi.replacement_quantity;
            const ru = String(oi.replacement_unit ?? "").trim();
            replacement =
              rq != null && Number.isFinite(Number(rq))
                ? `${replacementLabel} (${Number(rq)}${ru ? ` ${ru.toUpperCase()}` : ""})`
                : replacementLabel;
          }
          return {
            itemName: item?.name ?? "Unknown item",
            requestedQty: oi.quantity_requested,
            fulfilledQty: oi.quantity_fulfilled ?? 0,
            unit,
            reason: oi.shortage_reason ?? "",
            replacement,
          };
        });

        await sendShortageEmail({
          toEmail: chefEmail,
          chefName: updatedOrder.chef?.full_name ?? "Chef",
          restaurantName: updatedOrder.restaurant?.name ?? "Restaurant",
          deliveryDate: updatedOrder.delivery_date,
          shortages,
        });
      }
    }
  } catch (emailErr) {
    console.error("[EMAIL] Failed to send shortage notice email:", emailErr);
  }

  if (updatedOrder?.restaurant_id) {
    const item = updatedOrder.order_items?.find((oi: any) => oi.id === lineId);
    await recordOrderAudit(adminClient, {
      orderId,
      restaurantId: updatedOrder.restaurant_id,
      deliveryDate: updatedOrder.delivery_date ?? null,
      actorId: user.id,
      actorName: profileRaw.full_name ?? null,
      action: shouldClear ? "shortage_cleared" : "shortage_marked",
      detail: {
        item: item?.availability_item?.item?.name ?? "Unknown item",
        reason: shouldClear ? null : reason,
        ...(replacementLabel ? { replacement: replacementLabel } : {}),
      },
    });
  }

  return NextResponse.json({ data: updatedOrder, error: null });
}
