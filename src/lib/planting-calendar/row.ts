/**
 * Planting calendar — a `plantings` database row as the calendar reads it.
 * Every reader goes through `toPlantingRow`, so a field added to the calendar
 * is carried from the database in one place (feet per row were once dropped
 * on the way to the page because the page listed the fields itself).
 */

import type { Database } from "@/types/database";
import type { PlantingRow } from "./types";

type PlantingRecord = Database["public"]["Tables"]["plantings"]["Row"];

/** The columns `toPlantingRow` needs — a `select("*")` row always has them. */
export type PlantingSource = Pick<
  PlantingRecord,
  | "id"
  | "crop_name"
  | "variety"
  | "category"
  | "item_id"
  | "status"
  | "planting_stock"
  | "sow_date"
  | "transplant_date"
  | "harvest_start"
  | "harvest_end"
  | "termination_date"
  | "days_to_maturity"
  | "quantity"
  | "quantity_unit"
  | "location"
  | "notes"
> &
  Partial<
    Pick<PlantingRecord, "bed_feet" | "location_place" | "location_quadrant" | "location_rows" | "tasks_on" | "task_assignee_ids" | "harvest_size" | "seed_id">
  >;

export function toPlantingRow(p: PlantingSource): PlantingRow {
  return {
    id: p.id,
    crop_name: p.crop_name,
    variety: p.variety ?? null,
    category: p.category ?? null,
    item_id: p.item_id ?? null,
    status: p.status ?? null,
    planting_stock: p.planting_stock ?? null,
    sow_date: p.sow_date ?? null,
    transplant_date: p.transplant_date ?? null,
    harvest_start: p.harvest_start ?? null,
    harvest_end: p.harvest_end ?? null,
    termination_date: p.termination_date ?? null,
    days_to_maturity: p.days_to_maturity ?? null,
    quantity: p.quantity ?? null,
    quantity_unit: p.quantity_unit ?? null,
    bed_feet: typeof p.bed_feet === "number" ? p.bed_feet : p.bed_feet == null ? null : Number(p.bed_feet) || null,
    location: p.location ?? null,
    location_place: p.location_place ?? null,
    location_quadrant: p.location_quadrant ?? null,
    location_rows: p.location_rows ?? null,
    notes: p.notes ?? null,
    tasks_on: p.tasks_on === true,
    task_assignee_ids: Array.isArray(p.task_assignee_ids) ? p.task_assignee_ids : [],
    harvest_size: p.harvest_size === "baby" ? "baby" : p.harvest_size === "full" ? "full" : null,
    seed_id: p.seed_id ?? null,
  };
}
