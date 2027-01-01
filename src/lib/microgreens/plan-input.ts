import type { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { PLAN_HORIZON_DAYS } from "./constants";
import type { SowPlanInput } from "./sowPlan";

type Admin = ReturnType<typeof createAdminClient>;

// Every page is required. A truncated list of trays would inflate seed
// demand and a missing crop list would cancel real work.
export async function planRows<T>(
  build: (lo: number, hi: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const { data, error } = await fetchAllRows<T>(async (lo, hi) => {
    const page = await build(lo, hi);
    if (page.error || !Array.isArray(page.data)) throw new Error("Growing data is incomplete. Retry before using the plan.");
    return page;
  });
  if (error) throw new Error("Could not load the complete growing plan.");
  return data;
}

export async function loadSowPlanInput(admin: Admin, now: Date, farmId?: string): Promise<SowPlanInput> {
  const today = todayPacific(now);
  const horizon = addDaysISO(today, PLAN_HORIZON_DAYS);
  const [crops, demand, batches, trays, deliveryDates] = await Promise.all([
    planRows((lo, hi) => {
      let q = admin.from("microgreen_crops").select("*").eq("is_active", true);
      if (farmId) q = q.eq("farm_id", farmId);
      return q.order("id").range(lo, hi);
    }),
    planRows((lo, hi) =>
      admin.from("microgreen_demand").select("*").order("id").range(lo, hi)),
    planRows((lo, hi) =>
      admin.from("microgreen_batches").select("*").order("id").range(lo, hi)),
    planRows((lo, hi) =>
      admin.from("microgreen_trays").select("*").neq("status", "terminated").neq("status", "lost").order("id").range(lo, hi)),
    planRows<{ date: string }>((lo, hi) =>
      admin.from("delivery_dates").select("date").gte("date", today).lte("date", horizon).order("date").range(lo, hi)),
  ]);
  // Generated types predate interval_weeks and the per-unit yield map.
  return { crops, demand, batches, trays, deliveryDates: deliveryDates.map(d => d.date), now } as unknown as SowPlanInput;
}
