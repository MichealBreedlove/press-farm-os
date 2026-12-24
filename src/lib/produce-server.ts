import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { measured, referenceTotals, validBalance,
  type Balance, type Crop, type HarvestRow, type Movement, type ProduceData, type Reference } from "./produce";

export async function loadProduce(
  db: ReturnType<typeof createAdminClient>, farm: string, today: string, preview: boolean,
): Promise<ProduceData> {
  const since = addDaysISO(today,-6);
  // The generated DB types predate field_estimate and the two inventory tables.
  const admin = db as any;
  const [catalog, stock, history, harvested, delivered] = await Promise.all([
    fetchAllRows<Crop>((lo,hi) => admin.from("items")
      .select("id,name,unit_type,yield_unit,is_archived")
      .eq("farm_id",farm).order("id").range(lo,hi)),
    preview ? {data:[],error:null} : fetchAllRows<Balance>((lo,hi) => admin.from("produce_balances")
      .select("item_id,item_name,unit,amount,revision,updated_at")
      .eq("farm_id",farm).order("item_id").order("unit").range(lo,hi)),
    // Read from midnight UTC, then trim to Pacific calendar days across DST.
    preview ? {data:[],error:null} : fetchAllRows<Movement>((lo,hi) => admin.from("produce_movements")
      .select("id,item_id,unit,action,quantity,before_qty,after_qty,revision,note,actor_name,created_at")
      .eq("farm_id",farm).gte("created_at",since+"T00:00:00Z")
      .order("created_at",{ascending:false}).order("id").range(lo,hi)),
    fetchAllRows<HarvestRow>((lo,hi) => admin.from("planting_harvests")
      .select("id,plantings!inner(item_id),unit,quantity,source,notes,field_estimate")
      .eq("farm_id",farm).eq("plantings.farm_id",farm)
      .gte("harvested_on",since).lte("harvested_on",today).order("id").range(lo,hi))
      .then(r => r.error ? null : referenceTotals(measured(r.data))).catch(() => null),
    fetchAllRows<Reference>((lo,hi) => admin.from("delivery_items")
      .select("id,item_id,unit,quantity,deliveries!inner(delivery_date,status),items!inner(farm_id)")
      .eq("items.farm_id",farm).in("deliveries.status",["logged","finalized","closed"])
      .gte("deliveries.delivery_date",since).lte("deliveries.delivery_date",today)
      .order("id").range(lo,hi))
      .then(r => r.error ? null : referenceTotals(r.data)).catch(() => null),
  ] as const);
  if (catalog.error || stock.error || history.error || !stock.data.every(validBalance))
    throw new Error("Check produce inventory before recording changes");
  const movements = history.data.filter(m => {
    const day = todayPacific(new Date(m.created_at));
    return day >= since && day <= today;
  });
  return { crops: catalog.data, balances: stock.data, movements, since, today, harvested, delivered };
}
