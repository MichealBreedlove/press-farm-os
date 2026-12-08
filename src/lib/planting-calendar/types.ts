/**
 * Planting calendar — shared types. One `plantings` row is one sowing of one
 * crop in one place; the calendar reads its five dates as a timeline.
 */

export const PLANTING_STATUSES = ["planned", "planted", "growing", "harvesting", "terminated", "cancelled"] as const;
export type PlantingStatus = (typeof PLANTING_STATUSES)[number];

/** The slice of a `plantings` row the calendar needs. */
export interface PlantingRow {
  id: string;
  crop_name: string;
  variety: string | null;
  category: string | null;
  item_id: string | null;
  status: string | null;
  planting_stock: string | null;
  sow_date: string | null;
  transplant_date: string | null;
  harvest_start: string | null;
  harvest_end: string | null;
  termination_date: string | null;
  days_to_maturity: number | null;
  quantity: number | null;
  quantity_unit: string | null;
  /** Feet of EACH of its rows the planting takes; null / absent = the whole row. */
  bed_feet?: number | null;
  /** Free-text spot for ground outside the numbered rows ("Garlic field", "Back wall"). */
  location: string | null;
  location_place: string | null;
  location_quadrant: number | null;
  location_rows: string | null;
  notes: string | null;
  /** True = the calendar keeps this planting's sow / transplant / pull-out on the task list. */
  tasks_on?: boolean | null;
  /** Who its tasks go to; empty = the farm owner. */
  task_assignee_ids?: string[] | null;
  /** "baby" / "full" — the size it was planned to be picked at; null = full size. */
  harvest_size?: "baby" | "full" | null;
  /** The seed lot it is sown from, when one was picked. */
  seed_id?: string | null;
}

/** Where a planting is in its life on a given stretch of days. */
export type StageKey = "tray" | "growing" | "harvest" | "holding";

/** A run of days in one stage. Both ends are inclusive ISO dates. */
export interface StageSegment {
  stage: StageKey;
  start: string;
  end: string;
}

export type MilestoneKind = "sow" | "transplant" | "harvest_start" | "pull";

/** A dated thing that happens to a planting. */
export interface PlantingEvent {
  plantingId: string;
  kind: MilestoneKind;
  date: string;
  /** True once the planting's status says this already happened. */
  done: boolean;
}

/** The next thing to do for a planting, with how late it is. */
export interface PlantingAction extends PlantingEvent {
  overdue: boolean;
  /** Whole days from today; negative when overdue. */
  inDays: number;
}

/** An inclusive run of ISO dates. */
export interface DateSpan {
  start: string;
  end: string;
}

export interface Lane {
  key: string;
  label: string;
  plantingIds: string[];
  /** True for a numbered field row — the only lanes checked for shared ground. */
  isRow: boolean;
}

export interface LaneGroup {
  key: string;
  label: string;
  lanes: Lane[];
}

/** Two different crops in the same numbered row on the same days. */
export interface RowOverlap {
  laneKey: string;
  laneLabel: string;
  a: string;
  b: string;
  span: DateSpan;
}

/** A break in harvest between two sowings of the same crop. */
export interface SupplyGap extends DateSpan {
  days: number;
}

/** A month column of the scrolling timeline. */
export interface TimelineMonth {
  key: string;
  label: string;
  year: number;
  month: number;
  days: number;
  /** Days from the window start to the first of this month. */
  offset: number;
}

export interface TimelineWindow extends DateSpan {
  totalDays: number;
  months: TimelineMonth[];
}
