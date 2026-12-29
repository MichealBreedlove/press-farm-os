import { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { FORECAST_LOOKBACK_WEEKS } from "@/lib/microgreens/constants";
import { suggestTargets, type DeliverySample } from "@/lib/microgreens/demand-history";
import type { MicrogreenDemand } from "@/types/database";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { DemandGrid } from "@/components/admin/microgreens/DemandGrid";

// Always read live data. This page only uses the service-role client (no
// cookies), so without this Next's data cache replays the first load —
// a second edit then started from the copy taken before the first one.
export const dynamic = "force-dynamic";

export default async function DemandPage() {
  const admin = createAdminClient();
  const today = todayPacific();
  const [crops, restaurants, demand, history] = await Promise.all([
    fetchAllRows<{id:string; name:string; item_id:string|null}>((lo,hi) =>
      admin.from("microgreen_crops").select("id,name,item_id").eq("is_active",true).order("name").order("id").range(lo,hi)),
    fetchAllRows<{id:string; name:string}>((lo,hi) =>
      admin.from("restaurants").select("id,name").order("name").order("id").range(lo,hi)),
    fetchAllRows<MicrogreenDemand>((lo,hi) =>
      (admin as any).from("microgreen_demand").select("*").order("id").range(lo,hi)),
    fetchAllRows<DeliverySample>((lo,hi) => (admin as any).from("delivery_items")
      .select("id,item_id,unit,quantity,is_bonus,items!inner(category,is_archived),deliveries!inner(delivery_date,restaurant_id,status)")
      .eq("items.category","micros_leaves").eq("items.is_archived",false)
      .in("unit",["lg","sm","ea"]).in("deliveries.status",["logged","finalized","closed"])
      .gte("deliveries.delivery_date",addDaysISO(today,-7 * FORECAST_LOOKBACK_WEEKS))
      .lt("deliveries.delivery_date",today).order("id").range(lo,hi)),
  ]);

  return (
    <main className="pb-24">
      <EditorialHero
        eyebrow="Microgreens"
        title="Demand Targets"
        subtitle="Set per-unit targets per crop × restaurant × delivery day — weekly or on a multi-week cadence"
        backHref="/admin/microgreens"
      />
      <div className="px-4 max-w-5xl mx-auto">
        {crops.error || restaurants.error || demand.error ?
          <p role="alert">Could not load all targets. Reload before making changes.</p> :
          <DemandGrid crops={crops.data} restaurants={restaurants.data} demand={demand.data}
            suggestions={history.error ? null : suggestTargets(crops.data,history.data)} />}
      </div>
    </main>
  );
}
