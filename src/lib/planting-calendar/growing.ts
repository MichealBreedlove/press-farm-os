/**
 * Planting calendar — growing defaults per crop (build 4). A catalog item
 * carries how the crop is grown here: days to maturity at full and baby
 * size, how long it is picked, what a foot of row gives, how much seed a foot
 * or a cell takes, its plant family, and the standard jobs every planting of
 * it needs ("weed at day 14"). The planting sheet starts from them and the
 * task list gets the standard jobs. Nothing here guesses a number: a field
 * that is empty stays empty and is listed as missing.
 * Pure; tested in tests/lib/planting-growing.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { isIsoDate } from "./compute";
import type { PlantingRow } from "./types";

// ── Plant families (rotation) ────────────────────────────────────────

export const PLANT_FAMILIES = [
  { key: "brassica", label: "Brassicas", examples: "broccoli, cauliflower, kale, mustard, radish, turnip" },
  { key: "allium", label: "Alliums", examples: "onion, garlic, leek, chive" },
  { key: "legume", label: "Legumes", examples: "pea, bean, fava" },
  { key: "nightshade", label: "Nightshades", examples: "tomato, pepper, eggplant, potato" },
  { key: "cucurbit", label: "Cucurbits", examples: "squash, cucumber, melon" },
  { key: "umbel", label: "Carrot family", examples: "carrot, fennel, parsley, cilantro, chervil" },
  { key: "beet", label: "Beet family", examples: "beet, chard, spinach" },
  { key: "aster", label: "Lettuce family", examples: "lettuce, chicory, marigold, sunflower" },
  { key: "mint", label: "Mint family", examples: "basil, mint, shiso, sage" },
  { key: "grass", label: "Grasses", examples: "corn" },
  { key: "other", label: "Other", examples: "" },
] as const;

export type PlantFamily = (typeof PLANT_FAMILIES)[number]["key"];

const FAMILY_KEYS: readonly string[] = PLANT_FAMILIES.map((f) => f.key);

export function plantFamilyLabel(key: string | null | undefined): string | null {
  return PLANT_FAMILIES.find((f) => f.key === key)?.label ?? null;
}

// ── Standard jobs ────────────────────────────────────────────────────

/** A job every planting of a crop needs, a set number of days after it is sown or goes in the ground. */
export interface StandardTask {
  /** Stable key, so renaming the job does not make a second task. */
  id: string;
  title: string;
  /** Spanish for the crew; null = worked out for common jobs, else English. */
  title_es: string | null;
  /** Days after `from`. */
  day: number;
  from: "sow" | "transplant";
}

export const MAX_STANDARD_TASKS = 8;
const TASK_ID = /^[a-z0-9]{4,16}$/;

/** Spanish for the jobs that come up on every farm. Exact matches only — anything else is left for a person to translate. */
const CARE_ES: Record<string, string> = {
  weed: "Deshierbar",
  thin: "Ralear",
  water: "Regar",
  fertilize: "Fertilizar",
  mulch: "Acolchar",
  stake: "Entutorar",
  trellis: "Entutorar",
  prune: "Podar",
  "hill up": "Aporcar",
  cover: "Cubrir",
  uncover: "Destapar",
  check: "Revisar",
};

export function careTaskSpanish(title: string): string | null {
  return CARE_ES[title.trim().toLowerCase()] ?? null;
}

/**
 * Clean a list of standard jobs: a title, a day from 0 to 365, counted from
 * the sowing or the transplant. A job with no usable title is dropped; a bad
 * day or more than eight jobs is an error.
 */
export function sanitizeStandardTasks(value: unknown): { tasks: StandardTask[]; error: string | null } {
  if (value === null || value === undefined) return { tasks: [], error: null };
  if (!Array.isArray(value)) return { tasks: [], error: "Standard jobs must be a list." };
  const tasks: StandardTask[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const title = typeof r.title === "string" ? r.title.trim().slice(0, 80) : "";
    if (!title) continue;
    const day = typeof r.day === "number" ? r.day : Number(r.day);
    if (!Number.isInteger(day) || day < 0 || day > 365) {
      return { tasks: [], error: `"${title}" needs a day between 0 and 365.` };
    }
    let id = typeof r.id === "string" && TASK_ID.test(r.id) ? r.id : `job${i + 1}`;
    // Appending and truncating a full-length key would repeat it forever.
    let duplicate = 0;
    while (seen.has(id)) id = id.length < 16 ? `${id}x` : `job${i + 1}x${++duplicate}`;
    seen.add(id);
    const es = typeof r.title_es === "string" ? r.title_es.trim().slice(0, 80) : "";
    tasks.push({ id, title, title_es: es || null, day, from: r.from === "transplant" ? "transplant" : "sow" });
  }
  if (tasks.length > MAX_STANDARD_TASKS) return { tasks: [], error: `At most ${MAX_STANDARD_TASKS} standard jobs per crop.` };
  return { tasks, error: null };
}

/** Standard jobs read back from the database (never throws; bad rows are dropped). */
export function readStandardTasks(value: unknown): StandardTask[] {
  return sanitizeStandardTasks(value).tasks;
}

/**
 * The day a standard job falls on for one planting: `day` days after it was
 * sown, or after it went in the ground. A planting bought in as plants has no
 * sowing, so "from sowing" counts from the transplant; a direct sowing has no
 * transplant, so "from transplant" counts from the sowing.
 */
export function careDueDate(p: Pick<PlantingRow, "sow_date" | "transplant_date">, task: Pick<StandardTask, "day" | "from">): string | null {
  const sow = isIsoDate(p.sow_date) ? p.sow_date : null;
  const transplant = isIsoDate(p.transplant_date) ? p.transplant_date : null;
  const base = task.from === "transplant" ? (transplant ?? sow) : (sow ?? transplant);
  return base ? addDaysISO(base, task.day) : null;
}

// ── The numbers ──────────────────────────────────────────────────────

export const HARVEST_SIZES = ["full", "baby"] as const;
export type HarvestSize = (typeof HARVEST_SIZES)[number];

export function isHarvestSize(value: unknown): value is HarvestSize {
  return value === "full" || value === "baby";
}

/** The growing fields of a catalog item. */
export interface GrowingDefaults {
  days_to_maturity: number | null;
  days_to_maturity_baby: number | null;
  sow_method: string | null;
  indoor_start_weeks: number | null;
  harvest_window_days: number | null;
  yield_per_row_ft: number | null;
  yield_unit: string | null;
  seeds_per_row_ft: number | null;
  seeds_per_cell: number | null;
  plant_family: string | null;
  standard_tasks: StandardTask[];
}

const positive = (n: number | null | undefined): number | null => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

/** The columns of an `items` row the growing defaults are read from (numerics may arrive as strings). */
export interface GrowingSource {
  days_to_maturity?: number | null;
  days_to_maturity_baby?: number | null;
  sow_method?: string | null;
  indoor_start_weeks?: number | null;
  harvest_window_days?: number | null;
  yield_per_row_ft?: number | string | null;
  yield_unit?: string | null;
  seeds_per_row_ft?: number | string | null;
  seeds_per_cell?: number | string | null;
  plant_family?: string | null;
  standard_tasks?: unknown;
}

/** A catalog row's growing defaults, with empty and zero values read as "not set". */
export function growingFromItem(row: GrowingSource): GrowingDefaults {
  const num = (v: number | string | null | undefined) => positive(v === null || v === undefined || v === "" ? null : Number(v));
  return {
    days_to_maturity: num(row.days_to_maturity),
    days_to_maturity_baby: num(row.days_to_maturity_baby),
    sow_method: row.sow_method ?? null,
    indoor_start_weeks: num(row.indoor_start_weeks),
    harvest_window_days: num(row.harvest_window_days),
    yield_per_row_ft: num(row.yield_per_row_ft),
    yield_unit: row.yield_unit ?? null,
    seeds_per_row_ft: num(row.seeds_per_row_ft),
    seeds_per_cell: num(row.seeds_per_cell),
    plant_family: row.plant_family ?? null,
    standard_tasks: readStandardTasks(row.standard_tasks),
  };
}

/** Days from going in the ground to first harvest at a size; null when the catalog does not say. */
export function daysToMaturityFor(
  g: Pick<GrowingDefaults, "days_to_maturity" | "days_to_maturity_baby">,
  size: HarvestSize | null | undefined,
): number | null {
  return size === "baby" ? positive(g.days_to_maturity_baby) : positive(g.days_to_maturity);
}

/** Days to maturity below this are almost always a typo (microgreens are not planted on the calendar). */
export const SHORT_MATURITY_DAYS = 18;

export interface GrowingGap {
  field: keyof GrowingDefaults;
  label: string;
  /** True for a value that is there but looks wrong; false for one that is missing. */
  doubtful: boolean;
}

/**
 * What a crop's growing defaults are missing, most useful first. Days to
 * maturity under 18 are flagged as doubtful rather than missing: there is a
 * number, and it is probably wrong (Broccoli read 12).
 */
export function growingGaps(g: GrowingDefaults): GrowingGap[] {
  const out: GrowingGap[] = [];
  const dtm = positive(g.days_to_maturity);
  if (!dtm) out.push({ field: "days_to_maturity", label: "Days to maturity", doubtful: false });
  else if (dtm < SHORT_MATURITY_DAYS) out.push({ field: "days_to_maturity", label: `Days to maturity reads ${dtm}`, doubtful: true });
  const baby = positive(g.days_to_maturity_baby);
  if (baby && dtm && baby >= dtm) out.push({ field: "days_to_maturity_baby", label: "Baby size takes as long as full size", doubtful: true });
  if (g.sow_method === "transplant" && !positive(g.indoor_start_weeks)) {
    out.push({ field: "indoor_start_weeks", label: "Weeks in trays", doubtful: false });
  }
  if (!positive(g.harvest_window_days)) out.push({ field: "harvest_window_days", label: "How long it is picked", doubtful: false });
  if (!positive(g.yield_per_row_ft)) out.push({ field: "yield_per_row_ft", label: "Yield per foot of row", doubtful: false });
  if (!positive(g.seeds_per_row_ft) && !positive(g.seeds_per_cell)) {
    out.push({ field: g.sow_method === "transplant" ? "seeds_per_cell" : "seeds_per_row_ft", label: "Seed per foot or per cell", doubtful: false });
  }
  if (!g.plant_family) out.push({ field: "plant_family", label: "Plant family", doubtful: false });
  return out;
}

// ── Saving ───────────────────────────────────────────────────────────

function numberIn(v: unknown, min: number, max: number, integer: boolean): number | null | undefined {
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  if (integer && !Number.isInteger(n)) return undefined;
  return n;
}

const NUMBER_FIELDS: { key: string; label: string; min: number; max: number; integer: boolean }[] = [
  { key: "days_to_maturity", label: "Days to maturity", min: 0, max: 730, integer: true },
  { key: "days_to_maturity_baby", label: "Days to maturity (baby)", min: 0, max: 730, integer: true },
  { key: "indoor_start_weeks", label: "Weeks in trays", min: 0, max: 52, integer: true },
  { key: "harvest_window_days", label: "Harvest length", min: 0, max: 730, integer: true },
  { key: "yield_per_row_ft", label: "Yield per foot of row", min: 0, max: 100_000, integer: false },
  { key: "seeds_per_row_ft", label: "Seeds per foot of row", min: 0, max: 100_000, integer: false },
  { key: "seeds_per_cell", label: "Seeds per cell", min: 0, max: 1000, integer: false },
];

/**
 * Clean the growing fields of an item body. Only the keys present are
 * returned (it serves both a full save and a one-field correction). Units a
 * yield can be counted in are the caller's to name (`units`).
 */
export function sanitizeGrowingInput(
  body: unknown,
  units: readonly string[],
): { values: Record<string, number | string | StandardTask[] | null>; error: string | null } {
  if (!body || typeof body !== "object") return { values: {}, error: null };
  const b = body as Record<string, unknown>;
  const values: Record<string, number | string | StandardTask[] | null> = {};
  for (const f of NUMBER_FIELDS) {
    if (!(f.key in b) || b[f.key] === undefined) continue;
    const n = numberIn(b[f.key], f.min, f.max, f.integer);
    if (n === undefined) {
      return { values: {}, error: `${f.label} must be ${f.integer ? "a whole number" : "a number"} from ${f.min} to ${f.max.toLocaleString("en-US")}.` };
    }
    // Zero days, weeks or seeds is "not set".
    values[f.key] = n === 0 ? null : n;
  }
  if ("yield_unit" in b && b.yield_unit !== undefined) {
    const unit = typeof b.yield_unit === "string" ? b.yield_unit.trim() : "";
    if (unit && !units.includes(unit)) return { values: {}, error: "That yield unit is not one the catalog uses." };
    values.yield_unit = unit || null;
  }
  if ("plant_family" in b && b.plant_family !== undefined) {
    const family = typeof b.plant_family === "string" ? b.plant_family.trim() : "";
    if (family && !FAMILY_KEYS.includes(family)) return { values: {}, error: "That plant family is not on the list." };
    values.plant_family = family || null;
  }
  if ("standard_tasks" in b && b.standard_tasks !== undefined) {
    const { tasks, error } = sanitizeStandardTasks(b.standard_tasks);
    if (error) return { values: {}, error };
    values.standard_tasks = tasks;
  }
  return { values, error: null };
}
