import type {createAdminClient} from "@/lib/supabase/admin";
import {reportRows} from "./field-server";
import {performanceReport,intervals,type Data} from "./performance";

// Active manager only. Source rows, private harvest notes and employee details
// are never serialized to the client. Fetch both periods in one pass per table.
export async function readPerformance(db:ReturnType<typeof createAdminClient>,today:string,span:"7"|"28"){
  const {data:farm,error}=await db.from("farms").select("id").single();
  if(error||!farm?.id)throw new Error("Cannot verify the farm");
  const {prior,current}=intervals(today,span);
  type Row<K extends keyof Data>=Data[K][number];
  const own=(table:string,fields:string,date:string)=>(db as any).from(table).select("id,"+fields)
    .eq("farm_id",farm.id).gte(date,prior.start).lte(date,current.end);
  const [cuts,tasks,shifts,waste]=await Promise.all([
    reportRows<Row<"cuts">>(own("planting_harvests","planting_id,harvested_on,source,unit,quantity,notes,field_estimate,plantings(item_id,crop_name,variety,harvest_size,bed_feet,quantity,quantity_unit,location_quadrant,location_rows)","harvested_on")),
    reportRows<Row<"tasks">>(own("farm_tasks","type,due_date,status,completed_at","due_date")),
    reportRows<Row<"shifts">>(own("labor_entries","date,hours","date")),
    reportRows<Row<"waste">>((db as any).from("produce_movements").select("id,created_at,item_id,quantity,unit,produce_balances!inner(item_name)")
      .eq("farm_id",farm.id).eq("action","waste").gte("created_at",prior.from).lt("created_at",current.until)),
  ]);
  if(!cuts||!tasks||!shifts||!waste)throw new Error("Cannot compare incomplete records");
  return performanceReport(today,span,{cuts,tasks,shifts,waste});
}
