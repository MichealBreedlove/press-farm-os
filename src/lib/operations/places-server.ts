import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import type { Field, Places, Box, BoxCrop, Tray } from "./places";

export async function loadPlaces(db: ReturnType<typeof createAdminClient>, farmId: string, today: string): Promise<Places> {
  const admin = db as any;
  const [fields,boxes,crops,trays] = await Promise.all([
    fetchAllRows<Field>((lo,hi) => admin.from("plantings")
      .select("id,crop_name,variety,location,location_place,location_quadrant,location_rows,harvest_start,harvest_end,status")
      .eq("farm_id",farmId).in("status",["planned","planted","growing","harvesting"])
      .or("termination_date.is.null,termination_date.gte." + today)
      .order("harvest_start").order("id").range(lo,hi)),
    fetchAllRows<Box>((lo,hi) => admin.from("planter_boxes").select("id,name,location")
      .eq("farm_id",farmId).eq("is_active",true).order("sort_order").order("id").range(lo,hi)),
    fetchAllRows<BoxCrop>((lo,hi) => admin.from("planter_box_plantings").select("id,box_id,name")
      .eq("status","active").or("planted_date.is.null,planted_date.lte." + today)
      .or("end_date.is.null,end_date.gte." + today).order("id").range(lo,hi)),
    fetchAllRows<Tray>((lo,hi) => admin.from("microgreen_trays").select("id,status,location")
      .is("terminated_at",null).not("status","in","(terminated,lost)").lte("sow_date",today).order("id").range(lo,hi)),
  ]);
  if ([fields,boxes,crops,trays].some(r => r.error)) throw new Error("Incomplete location data");
  const own = new Set(boxes.data.map(b => b.id));
  return { fields: fields.data, boxes: boxes.data, boxCrops: crops.data.filter(c => own.has(c.box_id)), trays: trays.data };
}
