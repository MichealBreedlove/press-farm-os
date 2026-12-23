import { randomUUID } from "node:crypto";
import { busyMessage, deliveryLocked, isAddedExtra, lockedMessage, withDeliveryWrite } from "@/lib/delivery-write";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/deliveries?month=2026-04
 * Lists deliveries for a month with items.
 * Admin only.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month"); // e.g. "2026-04"

  const admin = createAdminClient(auth.user?.id);
  let query = admin
    .from("deliveries")
    .select(`
      id, delivery_date, status, total_value, notes, created_at,
      restaurants ( id, name ),
      delivery_items (
        id, quantity, unit, unit_price, line_total, size_label,
        items ( id, name, category )
      )
    `)
    .order("delivery_date", { ascending: false });

  if (month) {
    const start = `${month}-01`;
    const end = new Date(
      parseInt(month.split("-")[0]),
      parseInt(month.split("-")[1]),
      0
    )
      .toISOString()
      .slice(0, 10);
    query = query.gte("delivery_date", start).lte("delivery_date", end);
  }

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ deliveries: data });
}

/**
 * POST /api/deliveries
 * Body: { delivery_date, restaurant_id, notes?, items: [{ item_id, quantity, unit, unit_price }] }
 * Upserts delivery + delivery_items. Admin only.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  let body: {
    delivery_date: string;
    restaurant_id: string;
    notes?: string;
    expected_line_ids?: string[];
    expected_updated_at?: string | null;
    items: { id?: string; item_id: string; quantity: number; unit: string; unit_price: number; size_label?: string | null; is_bonus?: boolean; bonus_note?: string | null }[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { delivery_date, restaurant_id, notes, items } = body;

  if (!delivery_date || !/^\d{4}-\d{2}-\d{2}$/.test(delivery_date)) {
    return NextResponse.json({ error: "Invalid delivery_date" }, { status: 400 });
  }
  if (!restaurant_id) {
    return NextResponse.json({ error: "restaurant_id required" }, { status: 400 });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "items array required" }, { status: 400 });
  }

  const expected = body.expected_line_ids;
  if (!Array.isArray(expected) || !expected.every((id) => typeof id === "string") || new Set(expected).size !== expected.length) {
    return NextResponse.json({ error: "Refresh the delivery log and try again." }, { status: 409 });
  }
  const submittedIds = items.flatMap((row) => row.id ? [row.id] : []);
  if (submittedIds.some((id) => !expected.includes(id)) || new Set(submittedIds).size !== submittedIds.length) {
    return NextResponse.json({ error: "A delivery line changed. Refresh and try again." }, { status: 409 });
  }

  // Validate items. Normalize unit to lowercase before the DB CHECK
  // constraint sees it — the input on DeliveryLogForm renders uppercase
  // via CSS but submits the raw typed value, so 'LG' would otherwise
  // hit delivery_items_unit_check and surface as an opaque Postgres error.
  const ALLOWED_UNITS = new Set(['ea', 'sm', 'lg', 'gb', 'lbs', 'bu', 'qt', 'bx', 'cs', 'pt', 'kit']);
  for (const item of items) {
    if (!item.item_id) return NextResponse.json({ error: "Each item needs item_id" }, { status: 400 });
    if (!Number.isFinite(item.quantity) || item.quantity < 0) {
      return NextResponse.json({ error: "Invalid quantity" }, { status: 400 });
    }
    if (!Number.isFinite(item.unit_price) || item.unit_price < 0) {
      return NextResponse.json({ error: "Invalid unit_price" }, { status: 400 });
    }
    item.unit = String(item.unit ?? '').trim().toLowerCase();
    if (!ALLOWED_UNITS.has(item.unit)) {
      return NextResponse.json(
        { error: `Invalid unit "${item.unit}". Must be one of: ${[...ALLOWED_UNITS].join(', ')}` },
        { status: 400 },
      );
    }
  }

  const admin = createAdminClient(auth.user?.id);

  const response = await withDeliveryWrite(admin, delivery_date, async () => {
    // Upsert delivery record
    const { data: existing, error: readError } = await admin
      .from("deliveries")
      .select("id, status, closed_at, updated_at")
      .eq("delivery_date", delivery_date)
      .eq("restaurant_id", restaurant_id)
      .maybeSingle();

    if (readError) return NextResponse.json({ error: "Could not verify delivery" }, { status: 500 });
    if (deliveryLocked(existing)) return NextResponse.json({ error: lockedMessage }, { status: 409 });
    const stale = () => NextResponse.json({ error: "Delivery changed since you opened it. Refresh before saving." }, { status: 409 });
    if ((existing?.updated_at ?? null) !== body.expected_updated_at || (!existing && expected.length)) return stale();
    let deliveryId: string;
    type Prior = { id: string; item_id: string; is_bonus: boolean | null; received_at: string | null; source_tray_id: string | null };
    const byId = new Map<string, Prior>();
    // Ids of the lines a re-log replaces. They are deleted only AFTER the new
    // lines are in, so a failed insert can never leave the day at $0 (the old
    // delete-then-insert dropped every line before the insert was attempted,
    // and the update_delivery_total trigger then recomputed the total to 0).
    let previousLineIds: string[] = [];

    if (existing) {
      deliveryId = existing.id;
      const { data: previousLines, error: prevErr } = await admin
        .from("delivery_items")
        .select("id, item_id, is_bonus, received_at, source_tray_id")
        .eq("delivery_id", deliveryId);
      if (prevErr) {
        console.error("[deliveries POST] could not read existing lines:", prevErr);
        return NextResponse.json({ error: "Could not read the existing delivery" }, { status: 500 });
      }
      for (const row of previousLines ?? []) byId.set(row.id, row);
      previousLineIds = [...byId.keys()];
      if (previousLineIds.length !== expected.length || expected.some((id) => !byId.has(id)) ||
          items.some((line) => line.id && byId.get(line.id)?.item_id !== line.item_id)) return stale();
      const { error: updErr } = await admin
        .from("deliveries")
        .update({ notes: notes ?? null, status: "logged" })
        .eq("id", deliveryId);
      if (updErr) {
        console.error("[deliveries POST] delivery update failed:", updErr);
        return NextResponse.json({ error: "Could not update the delivery" }, { status: 500 });
      }
    } else {
      const { data: newDelivery, error: deliveryError } = await admin
        .from("deliveries")
        .insert({
          restaurant_id,
          delivery_date,
          notes: notes ?? null,
          status: "logged",
        })
        .select("id")
        .single();

      if (deliveryError) {
        console.error("[deliveries POST] delivery insert failed:", deliveryError);
        return NextResponse.json({ error: "Could not create the delivery" }, { status: 500 });
      }
      deliveryId = newDelivery.id;
    }

    // Save the submitted lines as one batch, then remove only retired IDs.
    const deliveryItems = items.map((item) => {
      const prior = item.id ? byId.get(item.id) : undefined;
      // Never adopt a supplied ID without finding it on this delivery.
      // Keep the retry ID for additions unless converted to an ordinary line.
      const retireExtra = prior && isAddedExtra(prior) && item.is_bonus !== true;
      return {
        id: prior && !retireExtra ? prior.id : randomUUID(),
        delivery_id: deliveryId,
        item_id: item.item_id,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: item.unit_price,
        size_label: item.size_label?.trim() || null,
        is_bonus: item.is_bonus ?? false,
        bonus_note: item.bonus_note ?? null,
        source_tray_id: prior?.source_tray_id ?? null,
        received_at: prior?.received_at ?? null,
      };
    });

    const { error: itemsError } = await admin
      .from("delivery_items")
      .upsert(deliveryItems, { onConflict: "id" });

    if (itemsError) {
      console.error("[deliveries POST] delivery_items save failed:", itemsError);
      // The previous lines are still in place — nothing was lost.
      return NextResponse.json(
        { error: "Could not save the delivery lines; the previous log is unchanged" },
        { status: 500 },
      );
    }

    const savedIds = new Set(deliveryItems.map((row) => row.id));
    previousLineIds = previousLineIds.filter((id) => !savedIds.has(id));
    if (previousLineIds.length > 0) {
      const { error: delErr } = await admin
        .from("delivery_items")
        .delete()
        .eq("delivery_id", deliveryId)
        .in("id", previousLineIds);
      if (delErr) {
        // New lines are in; the old ones linger. Surface it loudly rather than
        // silently doubling the day's total.
        console.error("[deliveries POST] could not remove replaced lines:", delErr);
        return NextResponse.json(
          { error: "Saved the new lines but could not remove the old ones — re-save the day" },
          { status: 500 },
        );
      }
    }

    // Fetch updated delivery with total (trigger recalculates total_value)
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id, total_value, status")
      .eq("id", deliveryId)
      .single();

    return NextResponse.json({ delivery }, { status: existing ? 200 : 201 });
  });
  return response ?? NextResponse.json({ error: busyMessage }, { status: 409 });
}

/**
 * DELETE /api/deliveries
 * Body: { scope: "all" } | { ids: string[] }
 *
 * Removes deliveries. delivery_items.delivery_id cascades on delete
 * (per migration 005), so the line items go with each parent row —
 * no manual cleanup needed.
 *
 * IMPORTANT: deliveries are the financial source of truth. The UI
 * gates this behind a typed confirmation; the server checks admin
 * role + requires an explicit `confirm: "DELETE"` body field as a
 * second guard to prevent accidental wipes from a bad client.
 *
 * Returns: { deleted: number, totalValueDeleted: number }
 */
export async function DELETE(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  let body: { scope?: string; ids?: unknown; confirm?: string };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (body.confirm !== "DELETE") {
    return NextResponse.json(
      { error: "Confirmation required — body must include { confirm: \"DELETE\" }" },
      { status: 400 },
    );
  }

  const admin = createAdminClient(auth.user?.id);

  // Compute "before" stats for the response so the UI can confirm what
  // was nuked. Cheap aggregate, runs against the same scope as the
  // delete itself.
  let baseQuery = admin.from("deliveries");

  let countBefore = 0;
  let valueBefore = 0;

  if (body.scope === "all") {
    const { data: stats } = await baseQuery.select("id, total_value");
    countBefore = (stats ?? []).length;
    valueBefore = (stats ?? []).reduce(
      (s: number, d: any) => s + (Number(d.total_value) || 0),
      0,
    );

    const { error } = await admin.from("deliveries").delete().not("id", "is", null);
    if (error) {
      console.error("DELETE all deliveries failed:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  } else if (Array.isArray(body.ids) && body.ids.length > 0) {
    const ids = body.ids.filter((v): v is string => typeof v === "string");
    if (ids.length === 0) {
      return NextResponse.json({ error: "ids must be a non-empty string array" }, { status: 400 });
    }
    const { data: stats } = await baseQuery.select("id, total_value").in("id", ids);
    countBefore = (stats ?? []).length;
    valueBefore = (stats ?? []).reduce(
      (s: number, d: any) => s + (Number(d.total_value) || 0),
      0,
    );

    const { error } = await admin.from("deliveries").delete().in("id", ids);
    if (error) {
      console.error("DELETE deliveries by id failed:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  } else {
    return NextResponse.json(
      { error: "Provide either scope: \"all\" or ids: string[]" },
      { status: 400 },
    );
  }

  return NextResponse.json({
    deleted: countBefore,
    totalValueDeleted: valueBefore,
  });
}
