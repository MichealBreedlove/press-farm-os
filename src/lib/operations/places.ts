import { addDays } from "@/lib/forecasting/dates";
import { formatLocation, type TaskLocation, type TaskPlace } from "@/lib/tasks/location";
import type { FieldLayout } from "@/lib/planting-calendar/layout";

export const sites = {
  all: "All locations", farm: "Farm", greenhouse: "Greenhouse", press: "PRESS garden",
  understudy: "Understudy garden", unplaced: "No location",
};
export type Site = keyof typeof sites;
export type Place = Exclude<Site, "all">;
export type Field = TaskLocation & {
  id: string; crop_name: string; variety: string | null; location: string | null;
  harvest_start: string | null; harvest_end: string | null; status: string;
  sow_date?: string | null; transplant_date?: string | null; termination_date?: string | null;
};
export type Box = { id: string; name: string; location: string | null; size?: string | null };
export type BoxCrop = { box_id: string; name: string; planted_date?: string | null; end_date?: string | null };
export type Pick = { day: string; quantity: number; unit: string };
export type Tray = {
  id?: string; status: string; location: string | null; tray_label?: string; sow_date?: string;
  crop?: string; harvest?: string; picks?: Pick[] | null;
};
export type History = { field: Field; picks: Pick[] };
export type Places = {
  fields: Field[]; boxes: Box[]; boxCrops: BoxCrop[]; trays: Tray[];
  layout?: FieldLayout | null; history?: History[] | null;
};

// Several Understudy boxes explicitly mention PRESS as a landmark. Classify by
// the leading site name and keep unknowns unplaced rather than guessing.
export function boxSite(location: string | null): Place {
  const name = location?.trim() ?? "";
  if (/^under[- ]?study\b/i.test(name)) return "understudy";
  if (/^press\b/i.test(name)) return "press";
  if (/^greenhouse\b/i.test(name)) return "greenhouse";
  if (/^farm\b/i.test(name)) return "farm";
  return "unplaced";
}

export function fieldSite(place: TaskPlace | null): Place {
  return place && Object.hasOwn(sites,place) ? place : "unplaced";
}
export const fieldLabel = (f: Field) => formatLocation(f) || f.location || "Location missing";

export function byPlace(data: Places, site: Site, today: string) {
  const fields = data.fields.filter(f => site === "all" || fieldSite(f.location_place) === site);
  const boxes = data.boxes.filter(b => site === "all" || boxSite(b.location) === site);
  const trays = site === "all" || site === "greenhouse" ? data.trays : [];
  const soon = addDays(today,6);
  const inWindow = fields.filter(f => f.status !== "planned" && f.harvest_start && f.harvest_start <= soon &&
    f.harvest_end && f.harvest_end >= today && f.harvest_end >= f.harvest_start);
  const missing = fields.filter(f => !f.harvest_start || !f.harvest_end || f.harvest_end < f.harvest_start);
  const past = fields.filter(f => f.harvest_end && f.harvest_start && f.harvest_end >= f.harvest_start && f.harvest_end < today);
  return { fields, boxes, trays, inWindow, missing, past };
}
