import { fetchAllRows } from "@/lib/fetch-all";
import { addDaysISO } from "@/lib/utils";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { DEFAULT_FIELD_LAYOUT, isBackup, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { toPlantingRow } from "@/lib/planting-calendar/row";
import { seedOrderList, type SeedLot as PlanLot } from "@/lib/planting-calendar/seed-order";
import type { SeedLot } from "./inventory";
import { reviewSeedUse, type SeedLink } from "./seed-use";
import { checkSeedLots } from "./seed-checks";

type Db = ReturnType<typeof createAdminClient>;
type Tables = Database["public"]["Tables"];
type Crop = Pick<Tables["items"]["Row"],"id" | "name" | "seeds_per_row_ft" | "seeds_per_cell">;
type Planned = Tables["plantings"]["Row"] & {seed_sowings:SeedLink[]};
type Factor = Pick<Tables["seeds"]["Row"],"id" | "seeds_per_unit">;

export function season(today: string) {
  return { start:addDaysISO(today,-14), end:addDaysISO(today,365) };
}

/** Use the same lots and remaining amounts as the stock panel. Never
 * interpret a failed count or a truncated read as an empty shelf. */
export async function loadSeedPlanning(
  db: Db, farm: string, today: string, inventoryLots: SeedLot[] | Promise<SeedLot[] | null>,
) {
  const range = season(today);
  // The plan reads are independent of inventory. Only reconcile once the
  // same verified lots used by the stock editor have arrived.
  const [rows,catalog,factors,layout,lots] = await Promise.all([
    fetchAllRows<Planned>((lo,hi) => db.from("plantings").select("*,seed_sowings(seed_id,amount_used)")
      .eq("farm_id",farm).gte("sow_date",range.start).lte("sow_date",range.end).order("id").range(lo,hi)),
    fetchAllRows<Crop>((lo,hi)=> db.from("items")
      .select("id,name,seeds_per_row_ft,seeds_per_cell").eq("farm_id",farm)
      .eq("is_archived",false).order("id").range(lo,hi)),
    fetchAllRows<Factor>((lo,hi)=> db.from("seeds").select("id,seeds_per_unit")
      .eq("farm_id",farm).order("id").range(lo,hi)),
    db.from("farm_settings").select("value").eq("farm_id",farm).eq("key","field_layout").maybeSingle(),
    inventoryLots,
  ]);
  if (!lots || rows.error || catalog.error || factors.error || layout.error) throw new Error("Seed plan unavailable");
  const perUnit = new Map(factors.data.map(f=>[f.id,f.seeds_per_unit]));
  const shelf: PlanLot[] = lots.filter(l=>l.status!=="exhausted" && l.status!=="discarded").map(l=>{
    if (!l.itemId || !l.unit || l.quantity == null || !Number.isFinite(l.quantity) || l.quantity < 0 || !perUnit.has(l.id))
      throw new Error("Verify seed lot counts.");
    return {
      id:l.id, name:l.name, checkDelivery:l.checkDelivery, itemId:l.itemId, variety:l.variety ?? null, onHand:l.quantity,
      unit:l.unit, status:l.status ?? null, packedForYear:l.packedForYear ?? null, seedsPerUnit:perUnit.get(l.id),
    };
  });
  const parsed = parseFieldLayout(layout.data?.value);
  // Default row lengths are illustrative and must never create a buy quantity.
  const lengths = parsed === DEFAULT_FIELD_LAYOUT ? { quadrants:{} } : parsed;
  // The left join retains unlogged rows within the same farm and date range.
  if (rows.data.some(p=>!Array.isArray(p.seed_sowings))) throw new Error("Verify linked sowings.");
  const records = rows.data.map(p=>({planting:toPlantingRow(p),links:p.seed_sowings}));
  const {reviews,logged,held,verifyStock} = reviewSeedUse(records,lots);
  // An ambiguous entry appears once under verification. Never present it
  // as either a new sowing to prepare or confirmed usage.
  const plantings = records.map(r=>r.planting).filter(p=>!isBackup(p) && !held.has(p.id));
  const plan = seedOrderList(plantings,new Map(catalog.data.map(c=>[c.id,c])),shelf,lengths,range,logged)
    .map(line=>verifyStock(checkSeedLots(line,lots)));
  return {plan,reviews};
}

export async function loadReorderPlan(db: Db, farm: string, today: string, lots: SeedLot[]) {
  return (await loadSeedPlanning(db,farm,today,lots)).plan;
}
