import { timeAdminStage } from "@/lib/admin-latency";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

// Share the navigation lookup only within this server render. The task badge
// uses the first farm, but stock operations must verify exactly one farm.
export const adminFarmIds = cache(async () => {
  const { data, count, error } = await timeAdminStage("farm.lookup", () => createAdminClient().from("farms").select("id", { count: "exact" }).limit(1));
  const first = error ? undefined : data?.[0]?.id;
  return { first, only: count === 1 ? first : undefined };
});
