import { createAdminClient } from "@/lib/supabase/admin";
import { addDays } from "@/lib/forecasting/dates";
import { DEFAULT_FIELD_LAYOUT, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { reportRows } from "@/lib/reports/field-server";
import type { Ordered } from "@/lib/planning/requests";
import type { Field } from "@/lib/planning/supply";
import { fieldReview, type Harvest, type ReviewItem } from "./field";
import { kitchenReview, type Restaurant } from "./demand";

// The active admin check happens before constructing this service client.
// A failed page invalidates that whole view. Neither free text notes nor
// order IDs, kitchen IDs or picking records are returned to the browser.
export async function readReview(today: string) {
  const db = createAdminClient() as any;
  const { data: farm, error } = await db.from("farms").select("id").single();
  if (error || !farm?.id) throw new Error("Cannot verify a single farm");
  const own = (table: string, fields: string) => db.from(table).select("id," + fields).eq("farm_id", farm.id);
  const [items, fields, picks, layout, restaurants, orders, events] = await Promise.all([
    reportRows<ReviewItem>(own("items","name,unit_type,yield_unit,yield_per_row_ft,is_archived")),
    reportRows<Field>(own("plantings","crop_name,item_id,variety,status,harvest_start,harvest_end,termination_date,bed_feet,quantity,quantity_unit,location_place,location_quadrant,location_rows,harvest_size")
      .in("status",["planned","planted","growing","harvesting","terminated"])),
    reportRows<Harvest>(own("planting_harvests","planting_id,quantity,unit,source,notes,harvested_on,field_estimate")),
    own("farm_settings","value").eq("key","field_layout").maybeSingle(),
    reportRows<Restaurant>(own("restaurants","slug")),
    reportRows<Ordered>(db.from("order_items")
      .select("id,quantity_requested,quantity_fulfilled,is_shorted,unit_type,size_label,color_key,variety_key,menu_section,availability_items(item_id),orders!inner(delivery_date,status,restaurant_id,event_date,restaurants!inner(farm_id))")
      .eq("orders.restaurants.farm_id", farm.id).in("orders.status",["submitted","in_progress","fulfilled"])
      .gte("orders.delivery_date", addDays(today,-406)).lte("orders.delivery_date",addDays(today,27))),
    reportRows<{ order_item_id: string }>(db.from("event_requests").select("id,order_item_id,restaurants!inner(farm_id)")
      .eq("restaurants.farm_id", farm.id).eq("status","accepted").not("order_item_id","is",null)),
  ]);
  if (!items) throw new Error("Cannot verify catalog");
  const map = parseFieldLayout(layout.data?.value);
  return {
    today,
    field: fields && picks && !layout.error ? fieldReview(today,items,fields,picks,
      map === DEFAULT_FIELD_LAYOUT ? { quadrants: {} } : map) : null,
    demand: restaurants && orders && events ? kitchenReview(today,items,restaurants,orders,events) : null,
  };
}

export type Review = Awaited<ReturnType<typeof readReview>>;
