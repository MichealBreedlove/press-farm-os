import { reportRows, measure } from "@/lib/reports/complete";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/reports/top-items?start=2026-01-01&end=2026-03-31&limit=10
 * Returns most ordered items by total value from delivery_items.
 * Admin only.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "10"), 50);

  const admin = createAdminClient();

  // Fetch delivery items with joins. `deliveries!inner` is load-bearing: a
  // filter on an embedded relation without !inner does NOT filter the parent
  // rows in PostgREST — it only nulls the embed, so start/end were silently
  // ignored and this endpoint returned all-time totals regardless of range.
  const result = await reportRows<any>((lo, hi) => {
    let query = admin
      .from("delivery_items")
      .select(`
        item_id, quantity, line_total, unit, size_label,
        items ( id, name, category, unit_type ),
        deliveries!inner ( delivery_date )
      `);

    if (start) query = query.gte("deliveries.delivery_date", start);
    if (end) query = query.lte("deliveries.delivery_date", end);

    return query.order("id").range(lo, hi);
  }).catch(() => null);
  if (!result) return NextResponse.json({ error: "Unable to load the complete report." }, { status: 503 });
  const { data } = result;

  // Aggregate quantities only within one unit and size
  const itemMap: Record<string, {
    item_id: string;
    name: string;
    category: string;
    unit: string;
    total_quantity: number;
    total_value: number;
    order_count: number;
  }> = {};

  for (const di of data ?? []) {
    if (!di.items || !di.deliveries) continue;
    const { key: id, size, unit } = measure(di);
    if (!itemMap[id]) {
      itemMap[id] = {
        item_id: di.item_id,
        name: [di.items.name, size].filter(Boolean).join(" · "),
        category: di.items.category,
        unit,
        total_quantity: 0,
        total_value: 0,
        order_count: 0,
      };
    }
    itemMap[id].total_quantity += Number(di.quantity ?? 0);
    itemMap[id].total_value += Number(di.line_total ?? 0);
    itemMap[id].order_count += 1;
  }

  const sorted = Object.values(itemMap)
    .sort((a, b) => b.total_value - a.total_value)
    .slice(0, limit);

  return NextResponse.json({ items: sorted });
}
