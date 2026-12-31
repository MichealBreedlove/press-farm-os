import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";

import { deliveryCsv } from "@/lib/delivery-csv";
import { fetchAllRows } from "@/lib/fetch-all";

// Reporting extract with stable IDs for controlled edits. One row per line.
// Signed deliveries stay read-only and an existing log needs its full export.
export async function GET(request: Request) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const restaurantId = searchParams.get("restaurantId");

  const admin = createAdminClient();

  if ([from,to].some(date => date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) ||
      (from && to && from > to)) return NextResponse.json({ error: "Check the date range." }, { status: 400 });

  let count: number | null = null;
  const { data, error } = await fetchAllRows(async (first, last) => {
    let query = admin.from("delivery_items").select(`
      id, item_id, quantity, unit, unit_price, line_total, size_label, is_bonus, bonus_note, source_tray_id,
      items(name), delivery:deliveries!inner(
        id, delivery_date, restaurant_id, status, notes, updated_at, closed_at, total_value, restaurants(name)
      )
    `, { count: "exact" });
    if (from) query = query.gte("delivery.delivery_date", from);
    if (to) query = query.lte("delivery.delivery_date", to);
    if (restaurantId) query = query.eq("delivery.restaurant_id", restaurantId);
    const page = await query.order("delivery_id").order("id").range(first, last);
    if (first === 0) count = page.count;
    return { data: page.data, error: page.error ?? (count !== page.count ? "Delivery count changed" : null) };
  });
  try {
    if (error || data.length !== Number(count) || count === null) throw new Error("Incomplete delivery data");
    return csvResponse(deliveryCsv(data));
  } catch {
    return NextResponse.json({ error: "Could not verify every delivery line. Retry the export or check the totals." }, { status: 503 });
  }
}

function csvResponse(body: string) {
  const stamp = todayPacific();
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="press-farm-deliveries-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
