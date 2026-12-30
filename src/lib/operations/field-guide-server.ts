import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { todayPacific } from "@/lib/utils";
import type { FieldGuideData, Planting } from "./field-guide";

type Admin = ReturnType<typeof createAdminClient>;

// Called after an active manager check. Every query remains scoped to this
// installation. A partial read must never produce a map of apparently empty rows.
export async function loadFieldGuide(db: Admin): Promise<{farmId:string; initial:FieldGuideData}> {
  const farm=await db.from("farms").select("id").single();
  if (farm.error || !farm.data?.id) throw new Error("Cannot identify a single farm");
  const farmId=farm.data.id;
  const [layout,rows]=await Promise.all([
    db.from("farm_settings").select("value").eq("farm_id",farmId).eq("key","field_layout").maybeSingle(),
    fetchAllRows<Planting>((lo,hi)=>(db as any).from("plantings")
      .select("id,item_id,crop_name,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,location_place,location_quadrant,location_rows,bed_feet,quantity,quantity_unit")
      .eq("farm_id",farmId).or("status.is.null,status.not.in.(terminated,cancelled)").order("id").range(lo,hi)),
  ]);
  if (layout.error || rows.error) throw new Error("Incomplete field records");
  return {farmId,initial:{today:todayPacific(),setting:layout.data,plantings:rows.data}};
}
