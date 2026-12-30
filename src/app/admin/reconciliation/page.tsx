import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { parseFieldLayout } from "@/lib/planting-calendar/layout";
import { loadProduce } from "@/lib/produce-server";
import { todayPacific } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { harvestSummary, type FieldRow, type Cut } from "@/lib/reconciliation";
import Reconciliation from "./Reconciliation";

export const dynamic = "force-dynamic";

async function records(today:string, preview:boolean) {
  const db=createAdminClient();
  const {data:farm,error}=await db.from("farms").select("id").single();
  if (error || !farm?.id) throw new Error("Farm unavailable");
  const [produce,fields,picks,layout]=await Promise.all([
    loadProduce(db,farm.id,today,preview),
    fetchAllRows<FieldRow>((lo,hi)=>(db as any).from("plantings")
      .select("id,crop_name,item_id,variety,status,harvest_start,harvest_end,termination_date,bed_feet,quantity,quantity_unit,location,location_place,location_quadrant,location_rows,harvest_size")
      .eq("farm_id",farm.id).or("status.is.null,status.neq.cancelled").order("id").range(lo,hi)),
    fetchAllRows<Cut>((lo,hi)=>(db as any).from("planting_harvests")
      .select("id,planting_id,quantity,unit,source,notes,harvested_on,field_estimate,updated_at,order_item_id,order_items(picked_at,orders(restaurants(name)))")
      .eq("farm_id",farm.id).lte("harvested_on",today).order("id").range(lo,hi)),
    db.from("farm_settings").select("value").eq("farm_id",farm.id).eq("key","field_layout").maybeSingle(),
  ]);
  if (fields.error || picks.error) throw new Error("Incomplete harvest history");
  return {produce,harvests:harvestSummary(today,fields.data,picks.data,layout.error ? undefined : parseFieldLayout(layout.data?.value))};
}

export default async function ReconciliationPage() {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status===401 ? "/login" : "/order");
  const practice=previewOnly();
  const data=await records(todayPacific(),practice).catch(()=>null);
  if (!data) return <main id="main" className="mx-auto max-w-lg space-y-4 p-6">
    <h1 className="page-title">Harvest &amp; stock</h1>
    <p role="alert">Some records could not load. Refresh before making changes.</p>
    <Link href="/admin/dashboard" className="inline-block py-3 underline">Back to Today</Link>
  </main>;
  return <Reconciliation key={data.produce.today} initial={data} practice={practice} />;
}
