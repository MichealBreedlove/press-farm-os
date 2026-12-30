import type { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import type { Period } from "./field";
import { reportRows } from "./field-server";
import { closedWeek, parseWeek, summarizeWeek, weeklyKey, type WeeklyInput } from "./weekly";

type Db = ReturnType<typeof createAdminClient>;

async function calculate(db: Db, farmId: string, period: Period) {
  const { start, end } = period;
  const admin = db as any;
  const own = (table: string, fields: string, date: string) => admin.from(table).select("id," + fields)
    .eq("farm_id", farmId).gte(date, start).lte(date, end);
  type Entry<K extends keyof WeeklyInput> = WeeklyInput[K][number];
  const [deliveries, expenses, shifts, lines, tasks, harvests] = await Promise.all([
    reportRows<Entry<"deliveries">>(admin.from("deliveries")
      .select("id,total_value,delivery_date,restaurant_id,closed_at,closed_by_name,restaurants!inner(farm_id,name)")
      .eq("restaurants.farm_id", farmId).in("status", ["logged","finalized","closed"])
      .gte("delivery_date", start).lte("delivery_date", end)),
    reportRows<Entry<"expenses">>(own("farm_expenses", "amount,category", "date")),
    reportRows<Entry<"shifts">>(own("labor_entries", "hours", "date")),
    reportRows<Entry<"lines">>(admin.from("order_items")
      .select("id,is_shorted,orders!inner(delivery_date,status,restaurants!inner(farm_id))")
      .eq("orders.restaurants.farm_id", farmId).in("orders.status", ["submitted","in_progress","fulfilled"])
      .gte("orders.delivery_date", start).lte("orders.delivery_date", end)),
    reportRows<Entry<"tasks">>(own("farm_tasks", "status,completed_at", "due_date")),
    reportRows<Entry<"harvests">>(own("planting_harvests", "source", "harvested_on")),
  ]);
  if (!deliveries || !expenses || !shifts || !lines || !tasks || !harvests) {
    throw new Error("Incomplete weekly records");
  }
  return summarizeWeek(period, { deliveries, expenses, shifts, lines, tasks, harvests }, new Date().toISOString());
}

// The caller verifies admin access or the cron bearer token first. Only the
// production cron may archive, and only for the two most recent closed weeks.
export async function weeklyPair(db: Db, today: string, requested?: string, mode: "view" | "live" | "archive" = "view") {
  if (mode === "archive" && (previewOnly() || requested)) throw new Error("Archive unavailable");
  const { data: farm, error } = await db.from("farms").select("id").single();
  if (error || !farm?.id) throw new Error("Cannot verify farm");
  const periods = Array.from({length: 13}, (_, i) => closedWeek(today, i));
  const index = Math.max(0, periods.slice(0, 12).findIndex(p => p.start === requested));
  const pair = periods.slice(index, index + 2);
  const records = new Map<string, string | null>();
  if (mode !== "live") {
    const saved = await db.from("farm_settings").select("key,value")
      .eq("farm_id", farm.id).in("key", pair.map(weeklyKey));
    if (saved.error || !saved.data) throw new Error("Archive unavailable");
    for (const row of saved.data) records.set(row.key, row.value);
  }
  const weeks = await Promise.all(pair.map(async period => {
    const key = weeklyKey(period);
    const saved = parseWeek(records.get(key) ?? null, period);
    if (mode === "archive" && records.has(key) && !saved) throw new Error("Invalid archive");
    return { key, saved: !!saved, report: saved ?? await calculate(db, farm.id, period) };
  }));
  const missing = weeks.filter(w => !w.saved);
  if (mode === "archive" && missing.length) {
    // UNIQUE(farm_id,key) handles overlapping retries. Never overwrite a prior close.
    const result = await db.from("farm_settings").upsert(missing.map(w => ({
      farm_id: farm.id, key: w.key, value: JSON.stringify(w.report),
    })), { onConflict: "farm_id,key", ignoreDuplicates: true });
    if (result.error) throw new Error("Archive failed");
  }
  return { current: weeks[0], prior: weeks[1], older: index < 11 ? periods[index + 1].start : null,
    newer: index > 0 ? periods[index - 1].start : null };
}
