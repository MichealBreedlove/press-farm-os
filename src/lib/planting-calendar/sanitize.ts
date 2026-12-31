/**
 * Planting calendar — request-body validation for /api/plantings. Pure;
 * tested in tests/lib/planting-calendar.test.ts.
 *
 * Only known columns survive, each coerced to the shape the table accepts.
 * `farm_id`, `id` and timestamps are never taken from the client.
 */

import { sanitizeLocation } from "@/lib/tasks/location";
import { expandSuccession, isIsoDate } from "./compute";
import { PLANTING_STATUSES } from "./types";

const CATEGORIES = ["micro", "flowers", "leaf", "brassicas", "roots", "fruit", "wilds", "herbs", "other"];
const GROWING_LOCATIONS = ["in_ground", "in_containers"];
const STOCKS = ["seeds", "plugs", "transplants", "cuttings", "bulbs", "other"];
export const QUANTITY_UNITS = ["rows", "row_ft", "plants", "trays", "containers", "beds", "sq_ft"] as const;

const DATE_KEYS = ["sow_date", "transplant_date", "harvest_start", "harvest_end", "termination_date"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PlantingValues = Record<string, string | number | boolean | string[] | null>;

export interface SanitizedPlanting {
  values: PlantingValues;
  error: string | null;
}

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

function oneOf(v: unknown, allowed: readonly string[]): string | null {
  return typeof v === "string" && allowed.includes(v) ? v : null;
}

function num(v: unknown, min: number, max: number, integer: boolean): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return integer ? Math.round(n) : n;
}

/**
 * Clean a planting body. With `partial` (PATCH) only the keys present are
 * returned; without it (POST) `crop_name` is required and `season` is set
 * from the first date.
 */
export function sanitizePlantingInput(body: unknown, opts: { partial?: boolean; fallbackYear?: number } = {}): SanitizedPlanting {
  if (!body || typeof body !== "object") return { values: {}, error: "Planting details are missing." };
  const b = body as Record<string, unknown>;
  const has = (k: string) => k in b;
  const values: PlantingValues = {};

  if (has("crop_name") || !opts.partial) {
    const name = text(b.crop_name, 120);
    if (!name) return { values: {}, error: "A crop name is required." };
    values.crop_name = name;
  }

  for (const k of DATE_KEYS) {
    // `undefined` is "not sent" (a change built in code, not parsed from JSON).
    if (!has(k) || b[k] === undefined) continue;
    if (b[k] === null || b[k] === "") values[k] = null;
    else if (isIsoDate(b[k])) values[k] = b[k] as string;
    else return { values: {}, error: `${k.replace(/_/g, " ")} is not a valid date.` };
  }

  if (has("variety")) values.variety = text(b.variety, 120);
  if (has("notes")) values.notes = text(b.notes, 2000);
  if (has("location")) values.location = text(b.location, 80);
  if (has("sowing_method")) values.sowing_method = text(b.sowing_method, 80);
  if (has("container_type")) values.container_type = text(b.container_type, 80);
  if (has("harvest_unit")) values.harvest_unit = text(b.harvest_unit, 40);
  if (has("category")) values.category = oneOf(b.category, CATEGORIES);
  if (has("growing_location")) values.growing_location = oneOf(b.growing_location, GROWING_LOCATIONS) ?? "in_ground";
  if (has("planting_stock")) values.planting_stock = oneOf(b.planting_stock, STOCKS) ?? "seeds";
  if (has("quantity_unit")) values.quantity_unit = oneOf(b.quantity_unit, QUANTITY_UNITS) ?? "plants";
  if (has("item_id")) values.item_id = typeof b.item_id === "string" && UUID.test(b.item_id) ? b.item_id : null;
  if (has("seed_id")) values.seed_id = typeof b.seed_id === "string" && UUID.test(b.seed_id) ? b.seed_id : null;
  if (has("days_to_maturity")) values.days_to_maturity = num(b.days_to_maturity, 1, 730, true);
  if (has("quantity")) values.quantity = num(b.quantity, 0, 1_000_000, true);
  if (has("beds")) values.beds = num(b.beds, 0, 10_000, true);
  if (has("bed_feet")) values.bed_feet = num(b.bed_feet, 0, 100_000, false);
  if (has("avg_yield")) values.avg_yield = num(b.avg_yield, 0, 1_000_000, false);
  if (has("avg_price")) values.avg_price = num(b.avg_price, 0, 1_000_000, false);
  if (has("projected_revenue")) values.projected_revenue = num(b.projected_revenue, 0, 100_000_000, false);

  if (has("harvest_size")) values.harvest_size = oneOf(b.harvest_size, ["baby", "full"]);

  // Its steps on the task list, and who they go to. People are checked against
  // the real list of assignable people by the route, not here.
  if (has("tasks_on")) values.tasks_on = b.tasks_on === true;
  if (has("task_assignee_ids")) {
    const list = Array.isArray(b.task_assignee_ids) ? b.task_assignee_ids : [];
    if (list.length > 20 || list.some((v) => typeof v !== "string" || !UUID.test(v))) {
      return { values: {}, error: "The people picked for its tasks are not valid." };
    }
    values.task_assignee_ids = Array.from(new Set(list as string[]));
  }

  if (has("status")) {
    const status = oneOf(b.status, PLANTING_STATUSES);
    if (!status) return { values: {}, error: "That status is not one the calendar knows." };
    values.status = status;
  }

  if (has("location_place") || has("location_quadrant") || has("location_rows")) {
    const loc = sanitizeLocation(b);
    values.location_place = loc.location_place;
    values.location_quadrant = loc.location_quadrant;
    values.location_rows = loc.location_rows;
  }

  // The season is the year the planting starts. An update only re-dates it
  // when the sow date itself moves — a new pull date must not change the year.
  if (opts.partial) {
    if (typeof values.sow_date === "string") values.season = Number(values.sow_date.slice(0, 4));
  } else {
    const firstDate = DATE_KEYS.map((k) => values[k]).find((d): d is string => typeof d === "string");
    values.season = firstDate ? Number(firstDate.slice(0, 4)) : (opts.fallbackYear ?? new Date().getUTCFullYear());
  }

  return { values, error: null };
}

/**
 * Rows to insert for a POST: the planting itself, or — when the body carries
 * `repeat: { everyDays, count }` — that many sowings spaced apart, each with
 * its own season year.
 */
export function plantingRowsFromBody(
  body: unknown,
  opts: { fallbackYear?: number } = {},
): { rows: PlantingValues[]; error: string | null } {
  const clean = sanitizePlantingInput(body, opts);
  if (clean.error) return { rows: [], error: clean.error };
  const repeat = (body as { repeat?: { everyDays?: unknown; count?: unknown } } | null)?.repeat;
  const count = num(repeat?.count, 1, 26, true) ?? 1;
  const everyDays = num(repeat?.everyDays, 1, 365, true) ?? 14;
  if (count <= 1) return { rows: [clean.values], error: null };
  if (!DATE_KEYS.some((k) => typeof clean.values[k] === "string")) {
    return { rows: [], error: "Repeating a planting needs at least a sow date." };
  }
  const rows = expandSuccession(clean.values as Record<string, string | null>, everyDays, count).map((row, index) => {
    const first = DATE_KEYS.map((k) => row[k]).find((d): d is string => typeof d === "string");
    return { ...clean.values, ...row, status: index === 0 ? clean.values.status ?? "planned" : "planned", season: first ? Number(first.slice(0, 4)) : clean.values.season } as PlantingValues;
  });
  return { rows, error: null };
}

/** As many plantings as one batch save takes. */
export const MAX_PLANTING_BATCH = 100;

/**
 * Rows to insert for a POST that carries `plantings: [...]` — a season copied
 * forward (build 6). Each one is cleaned like a single planting. They must
 * all carry the same fields: a bulk insert writes NULL, not the column's
 * default, into a field one row has and another lacks.
 */
export function plantingRowsFromBatch(
  list: unknown,
  opts: { fallbackYear?: number } = {},
): { rows: PlantingValues[]; error: string | null } {
  if (!Array.isArray(list) || list.length === 0) return { rows: [], error: "There are no plantings to add." };
  if (list.length > MAX_PLANTING_BATCH) {
    return { rows: [], error: `Add at most ${MAX_PLANTING_BATCH} plantings at a time.` };
  }
  const rows: PlantingValues[] = [];
  for (const [i, item] of list.entries()) {
    const clean = sanitizePlantingInput(item, opts);
    if (clean.error) return { rows: [], error: `Planting ${i + 1}: ${clean.error}` };
    rows.push(clean.values);
  }
  const fields = (row: PlantingValues) => Object.keys(row).sort().join(",");
  if (rows.some((row) => fields(row) !== fields(rows[0]!))) {
    return { rows: [], error: "Every planting in the list needs the same fields." };
  }
  return { rows, error: null };
}
