import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { dashboardWork, type DashboardTask } from "@/lib/dashboard-operations";
import type { TaskPerson } from "@/lib/tasks/people";
import { addDaysISO } from "@/lib/utils";
import { readySoon } from "@/lib/planting-calendar/harvest-record";
import { harvestWindow, plantingLabel, plantingWhere } from "@/lib/planting-calendar/compute";
import { toPlantingRow, type PlantingSource } from "@/lib/planting-calendar/row";

type Admin = ReturnType<typeof createAdminClient>;
export async function loadDashboardWork(admin: Admin, today: string) {
  try {
    const { data: farm, error: farmError } = await admin.from("farms").select("id").limit(1).maybeSingle();
    if (farmError || !farm?.id) return null;
    const [tasks, profiles] = await Promise.all([
      fetchAllRows<DashboardTask>((lo, hi) => (admin as any).from("farm_tasks")
        .select("id,title,type,status,due_date,due_kind,due_time,priority,source,assigned_to,assignee_ids,stage_group_id,stage_index,location_place,location_quadrant,location_rows")
        .eq("farm_id", farm.id).in("status", ["open", "snoozed"]).order("id").range(lo, hi)),
      fetchAllRows<{ id: string; full_name: string | null; role: TaskPerson["role"]; is_active: boolean | null }>((lo, hi) =>
        (admin as any).from("profiles").select("id,full_name,role,is_active").in("role", ["admin", "harvester", "head_farmhand"])
          .order("id").range(lo, hi)),
    ]);
    if (tasks.error || profiles.error) return null;
    const people: TaskPerson[] = profiles.data.filter((p) => p.is_active !== false)
      .map((p) => ({ id: p.id, name: p.full_name?.trim() || (p.role === "admin" ? "Farm owner" : "Farm hand"), role: p.role }))
      .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || a.name.localeCompare(b.name));
    return dashboardWork(tasks.data, people, today);
  } catch {
    return null;
  }
}

/** Same calendar forecast calculation; retain planned status instead of implying readiness. */
export async function loadDashboardHarvests(admin: Admin, today: string) {
  try {
    const result = await fetchAllRows<PlantingSource>((lo, hi) =>
      admin.from("plantings").select("*").gte("harvest_start", today).lte("harvest_start", addDaysISO(today, 7)).order("id").range(lo, hi));
    if (result.error) return null;
    return readySoon(result.data.map(toPlantingRow), today).map((p) => ({
      id: p.id, label: plantingLabel(p), where: plantingWhere(p),
      date: harvestWindow(p)?.start ?? today, planned: p.status === "planned",
    }));
  } catch {
    return null;
  }
}
