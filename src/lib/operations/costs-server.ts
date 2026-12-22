import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { costMonths, cropCosts, type CostData, type CostLine, type CostSetting } from "./costs";

export async function loadCosts(
  db: ReturnType<typeof createAdminClient>, farmId: string, today: string,
): Promise<CostData> {
  const months = costMonths(today);
  const admin = db as any;
  const [items, lines, ...saved] = await Promise.all([
    fetchAllRows<{id: string; name: string; is_archived: boolean}>((lo, hi) =>
      admin.from("items").select("id,name,is_archived").eq("farm_id", farmId).order("id").range(lo, hi)),
    fetchAllRows<CostLine>((lo, hi) => admin.from("delivery_items")
      .select("id,item_id,line_total,deliveries!inner(delivery_date,status),items!inner(farm_id)")
      .eq("items.farm_id", farmId).gte("deliveries.delivery_date", months[1] + "-01")
      .lte("deliveries.delivery_date", today).order("id").range(lo, hi)),
    ...months.map(month => fetchAllRows<CostSetting>((lo, hi) =>
      admin.from("farm_settings").select("id,key,value,updated_at").eq("farm_id", farmId)
        .like("key", "ops\\_cost\\_" + month + "\\_%").order("id").range(lo, hi))),
  ] as const);
  if ([items, lines, ...saved].some(r => r.error)) throw new Error("Could not load crop costs");
  return cropCosts(today, items.data, lines.data, saved.flatMap(s => s.data));
}
