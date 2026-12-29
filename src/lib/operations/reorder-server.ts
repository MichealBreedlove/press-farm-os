import { fetchAllRows } from "@/lib/fetch-all";
import { addDaysISO } from "@/lib/utils";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";
import { DEFAULT_FIELD_LAYOUT, isBackup, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { toPlantingRow } from "@/lib/planting-calendar/row";
import { seedOrderList, type SeedLot as PlanLot } from "@/lib/planting-calendar/seed-order";
import type { SeedLot } from "./inventory";
import { checkSeedLots } from "./seed-checks";

type Db = ReturnType<typeof createAdminClient>;
type Tables = Database["public"]["Tables"];
type Crop = Pick<Tables["items"]["Row"],"id" | "name" | "seeds_per_row_ft" | "seeds_per_cell">;
type Factor = Pick<Tables["seeds"]["Row"],"id" | "seeds_per_unit">;

export function season(today: string) {
  return { start:addDaysISO(today,-14), end:addDaysISO(today,365) };
}

/** Use the same lots and remaining amounts as the stock panel. Never
 * interpret a failed count or a truncated read as an empty shelf. */
export async function loadReorderPlan(db: Db, farm: string, today: string, lots: SeedLot[]) {
  const range = season(today);
  const [rows,catalog,factors,layout] = await Promise.all([
    fetchAllRows<Tables["plantings"]["Row"]>((lo,hi) => db.from("plantings").select("*")
      .eq("farm_id",farm).gte("sow_date",range.start).lte("sow_date",range.end).order("id").range(lo,hi)),
    fetchAllRows<Crop>((lo,hi)=> db.from("items")
      .select("id,name,seeds_per_row_ft,seeds_per_cell").eq("farm_id",farm)
      .eq("is_archived",false).order("id").range(lo,hi)),
    fetchAllRows<Factor>((lo,hi)=> db.from("seeds").select("id,seeds_per_unit")
      .eq("farm_id",farm).order("id").range(lo,hi)),
    db.from("farm_settings").select("value").eq("farm_id",farm).eq("key","field_layout").maybeSingle(),
  ]);
  if (rows.error || catalog.error || factors.error || layout.error) throw new Error("Seed plan unavailable");
  const perUnit = new Map(factors.data.map(f=>[f.id,f.seeds_per_unit]));
  const shelf: PlanLot[] = lots.filter(l=>l.status!=="exhausted" && l.status!=="discarded").map(l=>{
    if (!l.itemId || !l.unit || l.quantity == null || !Number.isFinite(l.quantity) || l.quantity < 0 || !perUnit.has(l.id))
      throw new Error("Verify seed lot counts.");
    return {
      id:l.id, itemId:l.itemId, variety:l.variety ?? null, onHand:l.quantity,
      unit:l.unit, status:l.status ?? null, packedForYear:l.packedForYear ?? null, seedsPerUnit:perUnit.get(l.id),
    };
  });
  const parsed = parseFieldLayout(layout.data?.value);
  // Default row lengths are illustrative and must never create a buy quantity.
  const lengths = parsed === DEFAULT_FIELD_LAYOUT ? { quadrants:{} } : parsed;
  const plantings = rows.data.map(toPlantingRow).filter(p=>!isBackup(p));
  return seedOrderList(plantings,new Map(catalog.data.map(c=>[c.id,c])),shelf,lengths,range)
    .map(line=>checkSeedLots(line,lots));
}
