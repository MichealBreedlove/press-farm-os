/** Shapes the server page hands to the planting calendar. */

/** A catalog item, with the growing data that pre-fills a new planting. */
export interface CatalogItem {
  id: string;
  name: string;
  category: string;
  days_to_maturity: number | null;
  sow_method: string | null;
  indoor_start_weeks: number | null;
}

/** An open sow / transplant / pull-out task from the task list, shown for reference. */
export interface FieldTask {
  id: string;
  title: string;
  type: string;
  due_date: string;
  where: string | null;
}

/** Values a new planting starts with when it is opened from a day or a row. */
export interface SheetDefaults {
  sow_date?: string;
  location_quadrant?: number;
  location_rows?: string;
}
