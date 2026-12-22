import type { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { harvestDays, type OpenDay } from "./harvest-days";

export async function loadHarvestDays(db: ReturnType<typeof createAdminClient>, today: string, requested: unknown) {
  const start = addDaysISO(today,-2);
  const [nearby, open] = await Promise.all([
    db.from("delivery_dates").select("date").gte("date",start)
      .lte("date",addDaysISO(today,8)).order("date"),
    // Same open statuses as the shared harvest sheet. Fetch date metadata
    // only. Stable paging keeps additional kitchens from hiding later dates.
    fetchAllRows<OpenDay>((from,to) => db.from("orders")
      .select("delivery_date,status").in("status",["submitted","in_progress"])
      .gte("delivery_date",start).order("delivery_date").order("id").range(from,to)),
  ]);
  return {
    ...harvestDays(today, nearby.error ? [] : (nearby.data ?? []).map(d => d.date),
      open.error ? [] : open.data, requested),
    datesUnavailable: !!nearby.error || !nearby.data || !!open.error,
  };
}
