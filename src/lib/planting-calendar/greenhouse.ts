/**
 * Planting calendar — the greenhouse: when each crop is sown in trays, how
 * many cells to sow, when it is moved to pots, when it goes out, and how much
 * room all of it takes week by week.
 *
 * Nothing here is saved on a planting. Every date comes from the planting's
 * own sow and transplant dates, so a row moved on the calendar moves its
 * greenhouse start. How each crop is started (tray size, pots, usual days
 * inside) is DATA in `farm_settings`, key `greenhouse_rules`, like the yield
 * rates: this repo is public.
 *
 * Room is counted in tray spaces: the 10 x 20 inches one standard tray takes.
 * Microgreen trays share the racks, so room is worked out with and without them.
 * Pure; tested in tests/lib/planting-greenhouse.test.ts.
 */

import { addDaysISO } from "@/lib/utils";
import { diffDays, hasTrayStage, isIsoDate, packTracks, plantingLabel, plantingWhereShort } from "./compute";
import type { FieldLayout } from "./layout";
import { isBackup, lineFactor } from "./layout";
import type { PlantingRow, TimelineWindow } from "./types";
import { rowFeetOf, rowShare } from "./yield-estimate";

export interface GreenhousePots {
  /** Pot width in inches. */
  inch: number;
  /** Days after sowing it is moved to pots. */
  day: number;
  /** Only a start that stays longer than this many days before planting out is potted. */
  over: number;
  /** The pots stand outside, so they take no greenhouse room. */
  outside?: boolean;
  /** Starts already in the greenhouse are potted too; left out, they stay in their trays. */
  alsoStarted?: boolean;
}

export interface GreenhouseRule {
  /** Any of these words in the crop name. */
  crop: string[];
  /** And, when given, any of these in the crop name or variety. */
  variety?: string[];
  /** Cells in the tray it is sown in. */
  cells: number;
  /** Share sown on top of the plants needed: 0.25 = a quarter more. */
  extra: number;
  /** Instead of `extra`: this many spare cells on one sowing day, shared by every variety the rule covers. */
  extraCells?: number;
  /** Usual days from sowing to planting out, shortest and longest. */
  days: [number, number];
  /** Plants in a foot of row, for a planting with no plant count. */
  plantsPerFoot?: number;
  pots?: GreenhousePots;
  /** Soil warmth it sprouts best at. */
  warmth?: string;
  note?: string;
}

/** Spare plants carried into pots: most losses are over by then. */
export const POT_SPARE = 0.1;
const TRAY_SQ_IN = 200;

const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const words = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((w) => typeof w === "string" && w.trim() !== "");

/** The saved rules; one that does not read is dropped. */
export function parseGreenhouseRules(value: string | null | undefined): GreenhouseRule[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list)) return [];
    return list.filter((r): r is GreenhouseRule => {
      const rule = r as GreenhouseRule | null;
      return (
        !!rule &&
        typeof rule === "object" &&
        words(rule.crop) &&
        (rule.variety === undefined || words(rule.variety)) &&
        num(rule.cells) &&
        typeof rule.extra === "number" &&
        rule.extra >= 0 &&
        (rule.extraCells === undefined || num(rule.extraCells)) &&
        Array.isArray(rule.days) &&
        rule.days.length === 2 &&
        rule.days.every(num) &&
        (rule.plantsPerFoot === undefined || num(rule.plantsPerFoot)) &&
        (rule.pots === undefined || (!!rule.pots && [rule.pots.inch, rule.pots.day, rule.pots.over].every(num)))
      );
    });
  } catch {
    return [];
  }
}

/** One rack: how many shelves, how many of them (from the bottom) have no lights, and the trays a shelf holds. */
export interface GreenhouseRack {
  shelves: number;
  dark: number;
  trays: number;
  /** "holding" = for microgreens ready to harvest; "spare" = stores equipment, trays only when needed. Neither is room for starts. */
  use?: "holding" | "spare";
}

/** Tray spaces, or trays, on shelves with lights and on the bottom shelves without. */
export interface TraySpaces {
  lit: number;
  dark: number;
  /** Harvest-stage trays use only the separate holding shelves. */
  holding?: number;
}

const whole = (n: unknown, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;

/** The racks as saved; empty when not entered or not readable. */
export function parseGreenhouseRacks(value: string | null | undefined): GreenhouseRack[] {
  if (!value) return [];
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list) || list.length > 50) return [];
    const ok = (r: GreenhouseRack | null) => !!r && whole(r.shelves, 50) && whole(r.dark, r.shelves) && whole(r.trays, 100) && (r.use === undefined || r.use === "holding" || r.use === "spare");
    return list.every(ok) ? (list as GreenhouseRack[]) : [];
  } catch {
    return [];
  }
}

/** Where starts can stand, and what the racks set aside for something else hold. */
export function rackSpaces(racks: GreenhouseRack[]): TraySpaces & { holding: number; spare: number } {
  const sum = (use: GreenhouseRack["use"], shelves: (r: GreenhouseRack) => number) =>
    racks.reduce((n, r) => n + (r.use === use ? shelves(r) * r.trays : 0), 0);
  return {
    lit: sum(undefined, (r) => r.shelves - r.dark),
    dark: sum(undefined, (r) => r.dark),
    holding: sum("holding", (r) => r.shelves),
    spare: sum("spare", (r) => r.shelves),
  };
}

function ruleFor(p: Pick<PlantingRow, "crop_name" | "variety">, rules: GreenhouseRule[]): GreenhouseRule | null {
  const has = (text: string, list: string[]) => list.some((w) => text.includes(w.toLowerCase()));
  const crop = p.crop_name.toLowerCase();
  const all = `${crop} ${(p.variety ?? "").toLowerCase()}`;
  return rules.find((r) => has(crop, r.crop) && (!r.variety || has(all, r.variety))) ?? null;
}

/** One sowing in the greenhouse: every planting of the crop and variety sown and planted out on the same days. */
export interface GreenhouseBatch {
  key: string;
  plantingIds: string[];
  /** Trays on the calendar in their own right that are shown here as part of their row. */
  trayIds: string[];
  crop: string;
  label: string;
  where: string[];
  sow: string;
  out: string;
  days: number;
  /** Already sown. */
  started: boolean;
  rule: GreenhouseRule | null;
  /** Plants the rows take; null = no count and no spacing to work one out from. */
  plants: number | null;
  /** Cells to sow, the extra included. */
  sowCells: number | null;
  /** Trays on record, for a start already in the greenhouse. */
  traysNow: number | null;
  pots: { date: string; inch: number; count: number; outside: boolean } | null;
  /** Inside longer or shorter than the crop usually is. */
  timing: "long" | "short" | null;
  /** Grown only if the other crop for the row is not chosen. */
  backup: boolean;
  /** Capacity-only reservations can have an unknown sow date or release date. */
  review?: string;
  assumeLit?: boolean;
}

const cropKey = (p: PlantingRow) => p.crop_name.trim().toLowerCase();

function plantsOf(p: PlantingRow, rule: GreenhouseRule | null, all: PlantingRow[], layout: FieldLayout): number | null {
  if (p.quantity_unit === "plants" && num(p.quantity)) return p.quantity;
  const feet = rowFeetOf(p, layout);
  if (!feet || !rule?.plantsPerFoot) return null;
  return Math.ceil((feet / rowShare(p, all)) * lineFactor(p) * rule.plantsPerFoot);
}

const varietyKey = (p: PlantingRow) => (p.variety ?? "").trim().toLowerCase();
const sowKey = (p: PlantingRow) => JSON.stringify([cropKey(p), p.sow_date]);
const batchKey = (p: PlantingRow) => JSON.stringify([
  sowKey(p), varietyKey(p), p.item_id, p.seed_id ?? null, p.transplant_date,
  p.location_place === "greenhouse" && p.quantity_unit === "trays" ? "trays" : "start",
]);

function trayRecord(p: PlantingRow) {
  return p.location_place === "greenhouse" && p.quantity_unit === "trays" &&
    p.status !== "cancelled" && p.status !== "terminated";
}

/**
 * A tray record and a field planting can describe the same start. Only join
 * them when one destination batch fits. Never let the order of field rows
 * decide which variety gets the standing trays or when they leave.
 */
export function greenhouseBatches(all: PlantingRow[], rules: GreenhouseRule[], layout: FieldLayout): GreenhouseBatch[] {
  const starts = all.filter((p) => p.status !== "cancelled" && p.status !== "terminated" && hasTrayStage(p));
  const inTrays = all.filter((p) => trayRecord(p) && num(p.quantity));
  const candidates = new Map<string, Map<string, PlantingRow>>();
  for (const p of starts) {
    if (p.location_place === "greenhouse" || p.status !== "planned") continue;
    const rows = candidates.get(sowKey(p)) ?? new Map<string, PlantingRow>();
    rows.set(batchKey(p), p);
    candidates.set(sowKey(p), rows);
  }
  const traysFor = new Map<string, PlantingRow[]>();
  const claimed = new Set<string>();
  for (const t of inTrays) {
    const rows = Array.from(candidates.get(sowKey(t))?.values() ?? []);
    const matches = rows.filter((r) =>
      !(t.item_id && r.item_id && t.item_id !== r.item_id) &&
      !(t.seed_id && r.seed_id && t.seed_id !== r.seed_id) &&
      !(varietyKey(t) && varietyKey(r) && varietyKey(t) !== varietyKey(r)));
    // Older mixed-variety records have no item or lot IDs. Keep the batch
    // together if one tray identifies the only row and the trays move together.
    const only = rows.length === 1 ? rows[0] : undefined;
    const mixed = !matches.length && only && !t.item_id && !only.item_id && !t.seed_id && !only.seed_id &&
      hasTrayStage(t) && inTrays.some((s) => !s.item_id && !s.seed_id && sowKey(s) === sowKey(t) &&
        s.transplant_date === t.transplant_date && varietyKey(s) === varietyKey(only));
    const sameDate = matches.filter((r) => r.transplant_date === t.transplant_date);
    const row = matches.length === 1 ? matches[0] : sameDate.length === 1 ? sameDate[0] : mixed ? only : undefined;
    if (!row) continue;
    claimed.add(t.id);
    traysFor.set(row.id, [...(traysFor.get(row.id) ?? []), t]);
  }

  const groups = new Map<string, PlantingRow[]>();
  for (const p of starts) {
    if (claimed.has(p.id)) continue;
    const key = batchKey(p);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  const batches = Array.from(groups, ([key, list]): GreenhouseBatch => {
    const first = list[0]!;
    const rule = ruleFor(first, rules);
    const sow = first.sow_date!;
    const out = first.transplant_date!;
    const days = diffDays(sow, out);
    const own = list.reduce((n, p) => n + (p.location_place === "greenhouse" && p.quantity_unit === "trays" ? (p.quantity ?? 0) : 0), 0);
    const trays = list.flatMap((p) => traysFor.get(p.id) ?? []);
    const traysNow = trays.reduce((n, t) => n + t.quantity!, 0) + own || null;
    const started = traysNow !== null || list.some((p) => (p.status ?? "planned") !== "planned");
    const counts = list.map((p) => plantsOf(p, rule, all, layout));
    const plants = counts.some((n) => n === null) ? null : counts.reduce<number>((n, c) => n + c!, 0);
    const pot = rule?.pots;
    const potted = !!pot && plants !== null && days > pot.over && pot.day < days && (!started || pot.alsoStarted === true);
    return {
      key,
      plantingIds: list.map((p) => p.id),
      trayIds: trays.map((t) => t.id),
      crop: first.crop_name,
      label: plantingLabel(first),
      where: Array.from(new Set(list.flatMap((p) => plantingWhereShort(p) ?? []))),
      sow,
      out,
      days,
      started,
      rule,
      plants,
      sowCells: plants === null || !rule ? null : Math.ceil(plants * (1 + rule.extra) - 1e-9),
      traysNow,
      pots: potted ? { date: addDaysISO(sow, pot.day), inch: pot.inch, count: Math.ceil(plants * (1 + POT_SPARE) - 1e-9), outside: pot.outside === true } : null,
      timing: !rule ? null : days > rule.days[1] ? "long" : days < rule.days[0] ? "short" : null,
      backup: list.every(isBackup),
    };
  }).sort((a, b) => a.sow.localeCompare(b.sow) || a.label.localeCompare(b.label));

  // A fixed number of spares is for the whole sowing, so each variety gets its share by plants.
  return batches.map((b) => {
    if (!b.rule?.extraCells || b.plants === null) return b;
    const total = batches.reduce((n, o) => n + (o.rule === b.rule && o.sow === b.sow ? (o.plants ?? 0) : 0), 0);
    return { ...b, sowCells: b.plants + Math.ceil((b.rule.extraCells * b.plants) / total - 1e-9) };
  });
}

/**
 * Include the calendar's "Other trays" in both capacity views. An open-ended
 * reservation lasts for the projection. It never creates a transplant date
 * on the timeline or adds another sowing to the work list.
 */
export function greenhouseCapacity(all: PlantingRow[], starts: GreenhouseBatch[], today: string): GreenhouseBatch[] {
  const covered = new Set(starts.flatMap((b) => [...b.plantingIds, ...b.trayIds]));
  const other = all.filter((p) => trayRecord(p) && !covered.has(p.id));
  if (!other.length) return starts;
  let end = starts.reduce((latest, b) => b.out > latest ? b.out : latest, addDaysISO(today, 42));
  for (const p of other) {
    if (isIsoDate(p.sow_date) && !isIsoDate(p.transplant_date) && !isIsoDate(p.termination_date)) {
      const horizon = addDaysISO(p.sow_date, 42);
      if (horizon > end) end = horizon;
    }
    for (const date of [p.transplant_date, p.termination_date]) {
      if (isIsoDate(date) && date > end) end = date;
    }
  }
  const reservations: GreenhouseBatch[] = [];
  for (const p of other) {
    const sow = isIsoDate(p.sow_date) ? p.sow_date : today;
    const release = [p.transplant_date, p.termination_date].filter(isIsoDate).sort()[0];
    const out = release ?? end;
    if (out <= sow) continue;
    const issues: string[] = [];
    if (!isIsoDate(p.sow_date)) issues.push("sow date missing, lights reserved");
    if (!release) issues.push("no exit date, reserved through projection");
    reservations.push({
      key: "standing:" + p.id, plantingIds: [p.id], trayIds: [],
      crop: p.crop_name, label: plantingLabel(p), where: ["Greenhouse"],
      sow, out, days: diffDays(sow, out), started: true, rule: null,
      plants: null, sowCells: null, traysNow: num(p.quantity) ? p.quantity : null,
      pots: null, timing: null, backup: isBackup(p),
      review: issues.join(", "), assumeLit: !isIsoDate(p.sow_date),
    });
  }
  return starts.concat(reservations);
}

/** Longest crop and variety written on a start's bar, in letters; past it the variety is left to the tap. */
const SHORT_LABEL = 38;

/** Crop and variety for a thin bar, without remarks in brackets ("Siam Queen Thai Basil (Maybe - …)"). */
export function startLabel(b: Pick<GreenhouseBatch, "label" | "crop">): string {
  const plain = (text: string) => text.replace(/\s*\([^)]*\)/g, "").trim();
  const label = plain(b.label);
  return label.length <= SHORT_LABEL ? label : plain(b.crop);
}

export interface PackedStart {
  batch: GreenhouseBatch;
  track: number;
  /** The day its words begin at: its first day on screen, or earlier when they would run off the end. */
  wordsFrom: string;
}

/**
 * Every start on screen, on as few lines as possible: starts of any crop share
 * a line when neither their bars nor their words meet. `wordDays` is how many
 * days of the timeline a start's words take; they may run past a short bar.
 */
export function packStarts(batches: GreenhouseBatch[], win: Pick<TimelineWindow, "start" | "end">, wordDays: (b: GreenhouseBatch) => number): { starts: PackedStart[]; count: number } {
  const placed = batches
    .filter((b) => b.sow <= win.end && b.out >= win.start)
    .map((batch) => {
      const days = Math.ceil(wordDays(batch));
      const first = batch.sow > win.start ? batch.sow : win.start;
      const latest = addDaysISO(win.end, 1 - days);
      const from = first <= latest ? first : latest > win.start ? latest : win.start;
      const wordsEnd = addDaysISO(from, days);
      return { batch, wordsFrom: from, start: from, end: wordsEnd > batch.out ? wordsEnd : batch.out };
    });
  const { tracks, count } = packTracks(placed.map((p) => ({ id: p.batch.key, start: p.start, end: p.end })));
  return { starts: placed.map((p) => ({ batch: p.batch, wordsFrom: p.wordsFrom, track: tracks[p.batch.key]! })), count };
}

/** Trays to fill on one sowing day, by tray size: small lots of the same size share a tray. */
export function traysToSow(batches: GreenhouseBatch[]): { cells: number; trays: number; sown: number }[] {
  const by = new Map<number, number>();
  for (const b of batches) if (b.rule && b.sowCells) by.set(b.rule.cells, (by.get(b.rule.cells) ?? 0) + b.sowCells);
  return Array.from(by, ([cells, sown]) => ({ cells, sown, trays: Math.ceil(sown / cells) })).sort((a, b) => a.cells - b.cells);
}

/** Pots of one width that stand in one tray space, touching. */
export function potsPerSpace(inch: number): number {
  return Math.max(1, Math.floor(TRAY_SQ_IN / (inch * inch)));
}

/** Days a new sowing stands on the bottom shelves before it needs light. An estimate, the same for every crop. */
export const SPROUT_DAYS = 7;

export interface GreenhouseWeek {
  /** Monday. */
  start: string;
  /** Tray spaces of starts under lights and still sprouting, on the week's fullest day. */
  lit: number;
  dark: number;
  /** Trays more than the racks hold, `others` included; 0 = it fits. */
  over: number;
  /** Most pots standing outside on any day of the week. */
  potsOutside: number;
}

/** Daily space by physical tray. A half tray cannot be shared across
 * different sow dates or cell sizes. Pots can share when the size matches. */
export function greenhouseDay(batches:GreenhouseBatch[], date:string) {
  const groups = new Map<string,{lit:boolean;count:number;size:number;labels:Set<string>}>();
  const unknown:string[]=[];
  let outside=0;
  for (const b of batches) {
    if (date < b.sow || date >= b.out) continue;
    const pots=b.pots && date>=b.pots.date ? b.pots : null;
    if (pots?.outside) { outside+=pots.count; continue; }
    const count=pots ? pots.count : b.traysNow ?? b.sowCells;
    const size=pots ? potsPerSpace(pots.inch) : b.traysNow ? 1 : b.rule?.cells;
    if (!count || !size || !Number.isSafeInteger(count) || !Number.isSafeInteger(size)) {
      unknown.push(b.review ? b.label + " (" + b.review + ", check tray count)" : b.label);
      continue;
    }
    if (b.review) unknown.push(b.label + " (" + b.review + ")");
    const lit=!!b.assumeLit || !!pots || date>=addDaysISO(b.sow,SPROUT_DAYS);
    const key=pots ? "pots:"+pots.inch : b.sow+"|"+size;
    const group=groups.get(key)??{lit,count:0,size,labels:new Set<string>()};
    group.count+=count;
    group.labels.add(b.label);
    groups.set(key,group);
  }
  let lit=0,dark=0;
  const loads=Array.from(groups.values(),g=>{
    const qty=Math.ceil(g.count/g.size);
    if (g.lit) lit+=qty; else dark+=qty;
    return {lit:g.lit, qty, label:[...g.labels].join(", ")};
  });
  return {lit,dark,loads,unknown,outside};
}

/**
 * Room taken, week by week, from the week of `from` through the last
 * planting-out. Sprouting trays go on the bottom shelves and spill onto lit
 * ones when those are full; a growing tray cannot use a shelf without lights.
 * `others` = growing trays that are not starts (microgreens), the same every
 * week; `over` is then how many fewer of them would make the week fit.
 */
export function greenhouseWeeks(batches: GreenhouseBatch[], from: string, room: TraySpaces, others: TraySpaces = { lit: 0, dark: 0 }): GreenhouseWeek[] {
  const last = batches.reduce((d, b) => (b.out > d ? b.out : d), from);
  const weekday = (new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7;
  const weeks: GreenhouseWeek[] = [];
  for (let start = addDaysISO(from, -weekday); start < last; start = addDaysISO(start, 7)) {
    let best = { lit: 0, dark: 0, need: -1 };
    let potsOutside = 0;
    for (let d = 0; d < 7; d++) {
      const { lit, dark, outside } = greenhouseDay(batches,addDaysISO(start,d));
      const need = lit + others.lit + Math.max(0, dark + others.dark - room.dark);
      if (need > best.need || (need === best.need && lit + dark > best.lit + best.dark)) best = { lit, dark, need };
      potsOutside = Math.max(potsOutside, outside);
    }
    weeks.push({ start, lit: best.lit, dark: best.dark, over: Math.max(0, best.need - room.lit), potsOutside });
  }
  return weeks;
}
