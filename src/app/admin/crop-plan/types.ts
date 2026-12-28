/** Shapes the server page hands to the planting calendar. */

import type { GrowingDefaults, PlantingSeedLog, PlantingTaskInfo } from "@/lib/planting-calendar";

/** What a save of one or more plantings brings back besides the rows. */
export interface SaveResult {
  /** The saved plantings' tasks as the task list now has them. */
  tasks?: PlantingTaskInfo[];
  /** Set when the planting saved but its tasks did not. */
  tasksError?: string | null;
  /** Set when something else the save should have done alongside could not be done (seed not taken off its lot). */
  notice?: string | null;
  /** The planting's entry in the seed log after a change of status; null = none. Absent = unchanged. */
  seedLog?: PlantingSeedLog | null;
}

/** A catalog item, with the growing defaults (build 4) that pre-fill a new planting. */
export interface CatalogItem extends GrowingDefaults {
  id: string;
  name: string;
  category: string;
  /** The units it is ordered in, comma-separated ("lg,sm"). */
  unit_type: string | null;
  /** True when the nightly job makes sow tasks for it. */
  recurring_sow_active: boolean;
}

/** An open sow / transplant / pull-out task from the task list, shown for reference. */
export interface FieldTask {
  id: string;
  title: string;
  type: string;
  due_date: string;
  /** "Week of …" / "By the end of …" when it is not for one day. */
  window?: string | null;
  where: string | null;
}

/** Values a new planting starts with when it is opened from a day or a row. */
export interface SheetDefaults {
  sow_date?: string;
  location_quadrant?: number;
  location_rows?: string;
}
