/**
 * Planting calendar — labels and the colour for each stage / milestone.
 * Every class is a static literal so Tailwind's scan of src/lib keeps it, and
 * each stays inside the brand families the admin calendar already uses:
 * blue = trays, green = in the ground, gold = harvest, grey = finished.
 */

import type { MilestoneKind, PlantingStatus, StageKey } from "./types";

/** `meaning` is the line beside the colour in the calendar's key, on screen and in print. */
export const STAGE_META: Record<StageKey, { label: string; meaning: string; bar: string }> = {
  tray: { label: "In trays", meaning: "started, not in the ground yet", bar: "bg-pf-master-blue/40" },
  growing: { label: "Growing", meaning: "in the ground, not ready to pick", bar: "bg-farm-green/35" },
  harvest: { label: "Harvest", meaning: "ready to pick", bar: "bg-amber-500" },
  holding: { label: "Still in the row", meaning: "picking is over, not pulled out", bar: "bg-farm-muted/30" },
};

export const STAGE_ORDER: StageKey[] = ["tray", "growing", "harvest", "holding"];

export const MILESTONE_META: Record<
  MilestoneKind,
  { label: string; verb: string; doneLabel: string; dot: string; chip: string }
> = {
  sow: { label: "Sow", verb: "Sow", doneLabel: "Sown", dot: "bg-farm-green", chip: "bg-farm-green-light text-farm-green" },
  transplant: {
    label: "Transplant",
    verb: "Transplant",
    doneLabel: "Transplanted",
    dot: "bg-pf-master-blue",
    chip: "bg-blue-50 text-blue-700",
  },
  harvest_start: {
    label: "First harvest",
    verb: "Start harvest",
    doneLabel: "Harvest started",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800",
  },
  pull: { label: "Pull out", verb: "Pull out", doneLabel: "Pulled out", dot: "bg-farm-muted", chip: "bg-gray-100 text-gray-600" },
};

export const MILESTONE_ORDER: MilestoneKind[] = ["sow", "transplant", "harvest_start", "pull"];

export const STATUS_META: Record<PlantingStatus, { label: string; badge: string }> = {
  planned: { label: "Planned", badge: "badge-blue" },
  planted: { label: "Sown", badge: "badge-green" },
  growing: { label: "Growing", badge: "badge-green" },
  harvesting: { label: "Harvesting", badge: "badge-gold" },
  terminated: { label: "Pulled out", badge: "badge-gray" },
  cancelled: { label: "Cancelled", badge: "badge-red" },
};

/** Statuses offered on the form, in life order. */
export const STATUS_CHOICES: PlantingStatus[] = ["planned", "planted", "growing", "harvesting", "terminated"];

export const QUANTITY_UNIT_LABELS: Record<string, string> = {
  rows: "rows",
  row_ft: "row feet",
  plants: "plants",
  trays: "trays",
  containers: "containers",
  beds: "beds",
  sq_ft: "sq ft",
};
