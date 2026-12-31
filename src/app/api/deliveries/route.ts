import { busyMessage, withDeliveryWrite } from "@/lib/delivery-write";
import { validDeliveryAmount } from "@/lib/delivery-amount";
import { saveDeliveryLogs } from "@/lib/delivery-save";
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
    removed_line_ids?: string[];
    expected_updated_at?: string | null;
    items: { id?: string; item_id: string; quantity: number; unit: string; unit_price: number; size_label?: string | null; is_bonus?: boolean; bonus_note?: string | null }[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid delivery" }, { status: 400 });
  const { delivery_date, restaurant_id, notes, items } = body;

  if (!delivery_date || !/^\d{4}-\d{2}-\d{2}$/.test(delivery_date)) {
    return NextResponse.json({ error: "Invalid delivery_date" }, { status: 400 });
  }
  if (!restaurant_id) {
    return NextResponse.json({ error: "restaurant_id required" }, { status: 400 });
  }
  if (!Array.isArray(items) || items.length === 0 || items.some(item => !item || typeof item !== "object")) {
    return NextResponse.json({ error: "items array required" }, { status: 400 });
  }

  const expected = body.expected_line_ids;
  if (!Array.isArray(expected) || !expected.every((id) => typeof id === "string") || new Set(expected).size !== expected.length) {
    return NextResponse.json({ error: "Refresh the delivery log and try again." }, { status: 409 });
  }
  const removed = body.removed_line_ids ?? [];
  if (!Array.isArray(removed) || !removed.every(id => typeof id === "string")) {
    return NextResponse.json({ error: "Invalid removed lines." }, { status: 400 });
  }
  const submittedIds = [...items.flatMap(row => row.id ? [row.id] : []), ...removed];
  if (submittedIds.length !== expected.length || submittedIds.some(id => !expected.includes(id)) ||
      new Set(submittedIds).size !== submittedIds.length) {
    return NextResponse.json({ error: "Save every line or use Remove to delete a line. Refresh and try again." }, { status: 409 });
  }

  // Validate items. Normalize unit to lowercase before the DB CHECK
  // constraint sees it — the input on DeliveryLogForm renders uppercase
  // via CSS but submits the raw typed value, so 'LG' would otherwise
  // hit delivery_items_unit_check and surface as an opaque Postgres error.
  const ALLOWED_UNITS = new Set(['ea', 'sm', 'lg', 'gb', 'lbs', 'bu', 'qt', 'bx', 'cs', 'pt', 'kit']);
  for (const item of items) {
    if (!item.item_id) return NextResponse.json({ error: "Each item needs item_id" }, { status: 400 });
    if (!Number.isFinite(item.quantity) || !validDeliveryAmount(item.quantity, false)) {
      return NextResponse.json({ error: "Invalid quantity" }, { status: 400 });
    }
    if (!Number.isFinite(item.unit_price) || !validDeliveryAmount(item.unit_price, true)) {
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
    const result = await saveDeliveryLogs(admin, [{
      delivery_date, restaurant_id, status: "logged", notes: notes ?? null,
      updated_at: body.expected_updated_at ?? null, removed_line_ids: removed,
      lines: items.map(item => ({
        id: item.id ?? null, item_id: item.item_id, quantity: item.quantity, unit: item.unit,
        unit_price: item.unit_price, size_label: item.size_label?.trim() || null,
        is_bonus: item.is_bonus === true, bonus_note: item.bonus_note ?? null,
      })),
    }], "manual");
    if (result instanceof NextResponse) return result;
    return NextResponse.json({ delivery: result.deliveries[0] }, { status: result.actions[0] === "Create" ? 201 : 200 });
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
