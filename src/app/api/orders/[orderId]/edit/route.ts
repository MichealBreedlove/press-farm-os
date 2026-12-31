import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/api-auth";
import { resolveOrderUnitPrice } from "@/lib/pricing";

/** An item's master size list ("Baby, Small, Medium" → ["Baby", "Small", "Medium"]). */
function itemSizes(item: { size?: string | null } | null | undefined): string[] {
  return String(item?.size ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

// Validate catalog choices and resolve prices here. The RPC compares the snapshot
// under lock, resolves availability and commits the complete edit, move or merge.
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;
  const { orderId } = await params;

  interface KeptLine {
    id: string;
    quantity_requested: number;
    /** undefined = leave the size alone; null / "" = clear it. */
    size_label?: string | null;
  }
  interface NewLine {
    item_id: string;
    unit_type?: string | null;
    size_label?: string | null;
    quantity_requested: number;
  }
  let body: {
    delivery_date?: string;
    freeform_notes?: string | null;
    kept_lines?: KeptLine[];
    expected?: { date: string; revision: string | null; status: string; notes: string | null;
      lines: Record<string, [number, string | null]> };
    new_lines?: NewLine[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const admin = createAdminClient(auth.user.id);

  if (!body?.expected?.lines || !Array.isArray(body.kept_lines) ||
      (body.new_lines != null && !Array.isArray(body.new_lines))) {
    return NextResponse.json({error:"Reload the current order before making changes."},{status:409});
  }
  if (new Set(body.kept_lines.map(l => l.id)).size !== body.kept_lines.length) {
    return NextResponse.json({error:"Check for duplicate order lines."},{status:400});
  }

  // Load the order + its current lines (with item_id and frozen unit price).
  const { data: order } = await (admin as any)
    .from("orders")
    .select(
      `
      id, restaurant_id, delivery_date, freeform_notes,
      order_items(
        id, availability_item_id, quantity_requested, unit_price_at_order, is_shorted, picked_at, received_at, dropped_at, pick_credit,
        unit_type, size_label, color_key, variety_key, menu_section, notes, created_by,
        availability_item:availability_items(
          id, item_id,
          item:items(id, name, unit_type, size, default_price, unit_prices, size_prices)
        )
      )
    `,
    )
    .eq("id", orderId)
    .single();

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const sourceDate: string = order.delivery_date;
  const targetDate: string = body.delivery_date || sourceDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return NextResponse.json({ error: "Invalid delivery date" }, { status: 400 });
  }
  const dateChanged = targetDate !== sourceDate;

  // The target must be a real delivery date — orders.delivery_date is an FK.
  const { data: dd } = await (admin as any)
    .from("delivery_dates")
    .select("date")
    .eq("date", targetDate)
    .maybeSingle();
  if (!dd) {
    return NextResponse.json(
      { error: "That delivery date doesn't exist yet. Publish availability for it first." },
      { status: 400 },
    );
  }

  const currentLines: any[] = order.order_items ?? [];
  if (currentLines.some(l => l.received_at || l.dropped_at) || (dateChanged && currentLines.some(l => l.picked_at || l.is_shorted || l.pick_credit))) {
    return NextResponse.json({error:"This order is being handled. Review its harvest and receiving records before moving it."},{status:409});
  }
  if ((body.kept_lines ?? []).some(line => {
    const prior = currentLines.find(l=>l.id===line.id);
    return prior?.is_shorted && Number(line.quantity_requested)!==Number(prior.quantity_requested);
  })) return NextResponse.json({error:"Clear the shortage before changing the requested quantity."},{status:409});
  const currentById = new Map<string, any>(currentLines.map((l) => [l.id, l]));

  // Catalog info for added lines (unit list + pricing).
  const newItemIds = (body.new_lines ?? []).map((l) => l.item_id).filter(Boolean);
  const itemInfo = new Map<string, any>();
  if (newItemIds.length > 0) {
    const { data: items } = await (admin as any)
      .from("items")
      .select("id, name, unit_type, size, default_price, unit_prices, size_prices")
      .in("id", newItemIds);
    for (const it of items ?? []) itemInfo.set(it.id, it);
  }

  interface DesiredLine {
    item_id: string;
    created_by: string;
    unit_type: string | null;
    size_label: string | null;
    color_key: string | null;
    variety_key: string | null;
    menu_section: string | null;
    quantity_requested: number;
    unit_price_at_order: number | null;
    notes: string | null; // chef's per-line note, carried with the line
    _existingId?: string; // present → carried over from a current line
  }
  const desiredLines: DesiredLine[] = [];

  for (const kept of body.kept_lines) {
    const cur = currentById.get(kept.id);
    if (!cur) return NextResponse.json({error:"The order changed. Reopen it and check the latest quantities."},{status:409});
    const qty = Number(kept.quantity_requested);
    if (!Number.isFinite(qty) || qty <= 0) return NextResponse.json({error:"Invalid quantity."},{status:400});

    // Size change (admin picks from the item's full size list — the per-cycle
    // override only limits what chefs see).
    const curSize: string | null = (cur.size_label ?? "").trim() || null;
    let size: string | null = curSize;
    let price: number | null = cur.unit_price_at_order ?? null;
    if (kept.size_label !== undefined) {
      const wanted = (kept.size_label ?? "").trim() || null;
      if (wanted !== curSize) {
        const item = cur.availability_item?.item;
        if (wanted && !itemSizes(item).includes(wanted)) {
          return NextResponse.json(
            { error: `${item?.name ?? "That item"} doesn't come in size "${wanted}".` },
            { status: 400 },
          );
        }
        size = wanted;
        // A size change re-prices the line at today's catalog price for the
        // new size (size_prices[size] → unit_prices[unit] → default_price),
        // per Micheal 2026-11-30. A line whose size is untouched keeps the
        // price it was ordered at.
        price = resolveOrderUnitPrice(
          {
            unitPrices: (item?.unit_prices ?? {}) as Record<string, number>,
            defaultPrice: typeof item?.default_price === "number" ? item.default_price : null,
            sizePrices: (item?.size_prices ?? null) as Record<string, number> | null,
          },
          cur.unit_type ?? null,
          wanted,
        );
      }
    }
    const itemId: string | undefined = cur.availability_item?.item_id;
    if (!itemId) return NextResponse.json({error:"Could not verify an existing item. Reload the order."},{status:409});
    desiredLines.push({
      item_id: itemId,
      created_by: cur.created_by ?? auth.user.id,
      unit_type: cur.unit_type ?? null,
      size_label: size,
      color_key: cur.color_key ?? null,
      variety_key: cur.variety_key ?? null,
      menu_section: cur.menu_section ?? null,
      quantity_requested: qty,
      unit_price_at_order: price,
      notes: cur.notes ?? null,
      _existingId: kept.id,
    });
  }

  for (const nl of body.new_lines ?? []) {
    const info = itemInfo.get(nl.item_id);
    if (!info) return NextResponse.json({error:"Could not verify a new item. Reload the order."},{status:409});
    const qty = Number(nl.quantity_requested);
    if (!Number.isFinite(qty) || qty <= 0) return NextResponse.json({error:"Invalid quantity."},{status:400});
    const unit =
      (nl.unit_type ?? "").trim() ||
      String(info.unit_type ?? "").split(",")[0]?.trim() ||
      null;
    const newSize = (nl.size_label ?? "").trim() || null;
    if (newSize && !itemSizes(info).includes(newSize)) {
      return NextResponse.json(
        { error: `${info.name ?? "That item"} doesn't come in size "${newSize}".` },
        { status: 400 },
      );
    }
    desiredLines.push({
      item_id: nl.item_id,
      created_by: auth.user.id,
      unit_type: unit,
      size_label: newSize,
      color_key: null,
      variety_key: null,
      menu_section: null,
      notes: null,
      quantity_requested: qty,
      unit_price_at_order: resolveOrderUnitPrice(
        {
          unitPrices: (info.unit_prices ?? {}) as Record<string, number>,
          defaultPrice: typeof info.default_price === "number" ? info.default_price : null,
          sizePrices: (info.size_prices ?? null) as Record<string, number> | null,
        },
        unit,
        newSize,
      ),
    });
  }

  if (desiredLines.length === 0) {
    return NextResponse.json(
      { error: "An order needs at least one item. Delete the order instead of emptying it." },
      { status: 400 },
    );
  }

  const {data: finalOrderId, error} = await (admin as any).rpc("admin_edit_order_v1", {
    p_order: orderId, p_actor: auth.user.id, p_expected: body.expected,
    p_target: targetDate, p_notes: body.freeform_notes ?? null, p_lines: desiredLines,
  });
  if (error || !finalOrderId) {
    const message = String(error?.message ?? "");
    if (message.includes("HARVEST_STARTED")) return NextResponse.json({
      error: "This change affects a pick or delivery already in progress. Review the harvest and receiving records first.",
    }, {status:409});
    if (message.includes("ORDER_CHANGED") || error?.code === "23505") return NextResponse.json({
      error: "The order changed. Reopen it and compare the latest quantities before saving. No edits were applied.",
    }, {status:409});
    console.error("Admin order edit failed", error);
    return NextResponse.json({error:"Could not confirm the full edit. Reload both dates before retrying."},{status:503});
  }
  return NextResponse.json({ data: { orderId: finalOrderId, delivery_date: targetDate }, error: null });
}
