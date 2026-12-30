import { fetchAllRows } from "@/lib/fetch-all";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Planting } from "./field-guide";
import { groundLanes, readSoil, type GroundData, type SoilEntry } from "./field-journal";

type Db=ReturnType<typeof createAdminClient>;
const prefix="ops_soil_v1_";

export async function loadGround(db:Db,farmId:string,today:string):Promise<GroundData> {
  const [past,items,rows]=await Promise.all([
    fetchAllRows<Planting>((lo,hi)=>db.from("plantings")
      .select("id,item_id,crop_name,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,location_place,location_quadrant,location_rows,bed_feet,quantity,quantity_unit")
      .eq("farm_id",farmId).eq("status","terminated").order("id").range(lo,hi)),
    fetchAllRows<{id:string;plant_family:string|null}>((lo,hi)=>db.from("items")
      .select("id,plant_family").eq("farm_id",farmId).order("id").range(lo,hi)),
    fetchAllRows<{key:string;value:string|null}>((lo,hi)=>db.from("farm_settings")
      .select("key,value").eq("farm_id",farmId).like("key",prefix+"%").order("created_at",{ascending:false}).order("id").range(lo,hi)),
  ]);
  if (past.error || items.error || rows.error) throw new Error("Could not verify the ground history.");
  const entries=rows.data.filter(s=>s.key.startsWith(prefix)).map(s=>{
    const entry=readSoil(JSON.parse(s.value??"null"),today);
    if (!entry || prefix+entry.id!==s.key) throw new Error("Could not verify a soil record.");
    return entry;
  });
  return {entries,past:past.data,families:Object.fromEntries(items.data.map(i=>[i.id,i.plant_family]))};
}

export class GroundConflict extends Error {}

/** One immutable key per observation. Retries reuse a UUID, and observations
 * from two managers on the same day cannot overwrite one another. */
export async function saveSoil(db:Db,farmId:string,entry:SoilEntry,today:string) {
  const layout=await db.from("farm_settings").select("value").eq("farm_id",farmId).eq("key","field_layout").maybeSingle();
  if (layout.error) throw new Error("Layout unavailable");
  const lanes=groundLanes({today,plantings:[],setting:layout.data});
  if (!lanes.some(l=>l.id===entry.row)) throw new GroundConflict("The row is no longer on the map. Reload and check the layout.");
  const key=prefix+entry.id;
  const value=JSON.stringify(entry);
  const result=await db.from("farm_settings").insert({farm_id:farmId,key,value}).select("value").single();
  if (result.error?.code==="23505") {
    const prior=await db.from("farm_settings").select("value").eq("farm_id",farmId).eq("key",key).single();
    if (prior.error || !prior.data) throw new Error("Could not confirm entry");
    if (prior.data.value!==value) throw new GroundConflict("This observation was already saved with different values. Refresh to check the entry.");
  } else if (result.error || result.data?.value!==value) throw new Error("Could not confirm entry");
  return entry;
}
