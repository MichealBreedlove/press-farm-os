import { needsDeliveryCheck } from "./seed-checks";
import { SEEDS_ENABLED } from "@/lib/constants";
import { fetchAllRows } from "@/lib/fetch-all";
import type { createAdminClient } from "@/lib/supabase/admin";
import { applyChange, parseChange, readStock, staleStock, type InventoryData, type SeedLot } from "./inventory";

type Db = ReturnType<typeof createAdminClient>;
const PREFIX = "ops_stock_v1_";
type Lot = { id: string; item_id: string; variety: string; quantity_unit: string; on_hand: number | null; is_low: boolean;
  status: string; notes?: string | null; packed_for_year: number | null; item: { name: string } | null };

// Seeds already deduct sowings in the database view. Keep their existing lot
// workflow as the sole source of truth, without copying seed counts into stock.
export async function loadLots(db: Db, farmId: string): Promise<SeedLot[]> {
  if (!SEEDS_ENABLED) return [];
  const { data, error } = await fetchAllRows<Lot>((from, to) =>
    (db as any).from("seeds_with_on_hand")
      .select("id,item_id,variety,quantity_unit,on_hand,is_low,status,notes,packed_for_year,item:items(name)")
      .eq("farm_id", farmId).in("status", ["active", "low", "exhausted"]).order("id").range(from, to));
  if (error) throw new Error("Could not load seed lots");
  return data.map(s => ({
    id: s.id, name: [s.item?.name, s.variety, s.packed_for_year].filter(Boolean).join(" · "),
    quantity: s.on_hand, unit: s.quantity_unit,
    itemId: s.item_id, variety: s.variety, status: s.status, packedForYear: s.packed_for_year,
    low: s.status !== "exhausted" && (s.is_low || s.status === "low" || (s.on_hand != null && s.on_hand <= 0)),
    checkDelivery: s.status !== "exhausted" && needsDeliveryCheck(s.notes),
  }));
}

export async function loadInventory(db: Db, farmId: string): Promise<InventoryData> {
  const [stock, seeds] = await Promise.all([
    fetchAllRows<{ key: string; value: string | null }>((from, to) => db.from("farm_settings")
      .select("key,value").eq("farm_id",farmId).like("key", PREFIX + "%").order("key").range(from,to)),
    loadLots(db,farmId).catch(() => null),
  ]);
  if (stock.error) throw new Error("Could not load inventory");
  return { stock: stock.data.filter(s => s.key.startsWith(PREFIX)).map(s => readStock(s.key.slice(PREFIX.length),s.value)),
    seeds: seeds ?? [], seedIssue: seeds === null };
}

export async function saveStock(db: Db, farmId: string, actor: string, input: unknown) {
  const change = parseChange(input);
  const key = PREFIX + change.id;
  const { data, error } = await db.from("farm_settings").select("value,updated_at")
    .eq("farm_id",farmId).eq("key", key).maybeSingle();
  if (error) throw new Error("Inventory read failed");
  const current = data ? readStock(change.id, data.value) : null;
  const stock = applyChange(current, change, actor, new Date().toISOString());
  const value = JSON.stringify(stock);

  // Migration 012 has UNIQUE(farm_id,key) and a before-update timestamp trigger.
  // The version above catches stale screens, this filter catches a concurrent save.
  if (data && !data.updated_at) throw staleStock();
  const write = data ? db.from("farm_settings").update({ value })
    .eq("farm_id",farmId).eq("key",key).eq("updated_at",data.updated_at!)
    : db.from("farm_settings").insert({ farm_id:farmId, key, value });
  const saved = await write.select("key").maybeSingle();
  if (saved.error?.code === "23505" || (!saved.error && !saved.data)) throw staleStock();
  if (saved.error) throw new Error("Inventory save failed");
  return stock;
}
