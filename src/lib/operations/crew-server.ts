import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import type { TaskPerson } from "@/lib/tasks/people";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { buildCrew, type CrewData, type CrewItem, type CrewTask } from "./crew";

type Profile = { id: string; full_name: string | null; role: string };
type Client = ReturnType<typeof createAdminClient>;

export async function loadCrew(db: Client, farmId: string, today: string): Promise<CrewData> {
  return (await loadCrewRecords(db, farmId, today)).crew;
}

// The briefing needs the original milestone and task links as well as the
// current crew view. Keep these records on the server.
export async function loadCrewRecords(db: Client, farmId: string, today: string) {
  const [members, tasks, plants, items, micros] = await Promise.all([
    fetchAllRows<Profile>((lo, hi) => db.from("profiles").select("id,full_name,role")
      .eq("is_active", true).in("role", ["admin", "head_farmhand", "harvester"]).order("id").range(lo,hi)),
    // Include every stage, even beyond this week, and previously cancelled keys.
    fetchAllRows<CrewTask>((lo, hi) => db.from("farm_tasks")
      .select("id,title,type,due_date,due_kind,status,source,assigned_to,assignee_ids,stage_group_id,stage_index,item_id,planting_id,planting_step,generator_key,microgreen_crop_id,microgreen_batch_id,completed_at,completed_by,location_place,location_quadrant,location_rows")
      .eq("farm_id", farmId).order("id").range(lo,hi)),
    fetchAllRows<Omit<PlantingRow,"notes">>((lo,hi) => db.from("plantings")
      .select("id,crop_name,variety,category,item_id,status,planting_stock,sow_date,transplant_date,harvest_start,harvest_end,termination_date,days_to_maturity,quantity,quantity_unit,bed_feet,location,location_place,location_quadrant,location_rows,tasks_on,task_assignee_ids")
      .eq("farm_id", farmId).in("status", ["planned","planted","growing","harvesting"]).order("id").range(lo,hi)),
    fetchAllRows<CrewItem>((lo,hi) => db.from("items")
      .select("id,category,standard_tasks").eq("farm_id",farmId).order("id").range(lo,hi)),
    fetchAllRows<{item_id:string|null}>((lo,hi) => db.from("microgreen_crops")
      .select("id,item_id").eq("farm_id",farmId).order("id").range(lo,hi)),
  ]);
  if ([members,tasks,plants,items,micros].some(result => result.error)) throw new Error("Crew records unavailable");
  const trayItems = new Set(micros.data.map(c => c.item_id).filter(Boolean));
  const people = members.data.flatMap<TaskPerson>(p => {
    if (p.role !== "admin" && p.role !== "head_farmhand" && p.role !== "harvester") return [];
    return [{ id:p.id, role:p.role, name:p.full_name?.trim() || (p.role === "admin" ? "Farm owner" : "Farm hand") }];
  }).sort((a,b) => Number(b.role === "admin") - Number(a.role === "admin") || a.name.localeCompare(b.name));
  // Catalog items can serve both a field crop and a tray recipe. A recipe
  // (even an inactive one) is not proof that a separate field planting is
  // tray work. Require explicit farm placement on both the planting and the
  // actual step, since a field transplant may first be sown in the greenhouse.
  const fieldRows = plants.data.filter(p => !p.item_id || !trayItems.has(p.item_id) ||
    (p.location_place === "farm" && p.quantity_unit !== "trays"));
  const crew = buildCrew(today, people, tasks.data, fieldRows.map(p => ({ ...p, notes:null })), items.data);
  crew.suggestions = crew.suggestions.filter(s => !s.item_id || !trayItems.has(s.item_id) || s.location_place === "farm");
  return { crew, plants: fieldRows.map(p => ({ ...p, notes: null })), tasks: tasks.data };
}
