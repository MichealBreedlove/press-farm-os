import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { plantingRowFeet } from "@/lib/planting-calendar/supply";
import { isBackup, type FieldLayout } from "@/lib/planting-calendar/layout";
import { isMeasuredHarvest } from "@/lib/yield-capture/measurement";
import type { Field, Picked } from "@/lib/planning/supply";

export type ReviewItem = {
  id: string; name: string; unit_type: string | null; yield_unit: string | null;
  yield_per_row_ft: number | null; is_archived: boolean;
};
export type Harvest = Picked & { id: string };
type Observation = { start: string; closed: string; feet: number; actual: number };
type Standing = { start: string; end: string; through: string; feet: number; picked: number };
type Group = {
  label: string; unit: string; catalog: number | null; rows: Observation[]; standing: Standing[];
};

const pack = (u?: string | null) => u?.trim().toLowerCase() || "";
const rates = (rows: Observation[]) => rows.map(r => r.actual / r.feet).sort((a,b) => a-b);
function median(values: number[]) {
  if (values.length < 3) return null;
  const m = Math.floor(values.length / 2);
  return values.length % 2 ? values[m] : (values[m - 1] + values[m]) / 2;
}

// Compare matched forecasts on exactly the same harvests. The completed
// field being tested and any overlapping fields cannot train its prediction.
function evaluate(group: Group, today: string) {
  const { rows, standing, label, unit, catalog } = group;
  rows.sort((a,b) => a.closed.localeCompare(b.closed));
  const replay = rows.slice(-12).map(row => {
    const training = rows.filter(p => p.closed < row.start).slice(-12);
    const rate = median(rates(training));
    return { ...row, predicted: rate === null ? null : rate * row.feet,
      reference: catalog === null ? null : catalog * row.feet, examples: training.length };
  });
  const scored = replay.filter(r => r.predicted !== null).slice(-6);
  const volume = scored.reduce((n,r) => n + r.actual, 0);
  const error = (key: "predicted" | "reference") =>
    volume ? scored.reduce((n,r) => n + Math.abs(r[key]! - r.actual), 0) / volume : null;
  const learnedError = error("predicted");
  const catalogError = catalog === null ? null : error("reference");
  const recent = rates(rows.slice(-12));
  const learned = median(recent);
  // Require a material improvement on at least three unseen plantings
  // before preferring a measured rate to an existing catalog rate.
  const useMeasured = learned !== null && (catalog === null ||
    (scored.length >= 3 && learnedError !== null && catalogError !== null &&
      learnedError <= 0.45 && learnedError < catalogError * 0.9));
  const chosen = useMeasured ? learned : catalog;
  function remaining(p: Standing, rate: number | null) {
    if (rate === null) return null;
    const total = p.feet * rate;
    const days = daysBetween(p.start > today ? p.start : today, p.through) + 1;
    return Math.max(0, Math.min(total - p.picked, total * days / (daysBetween(p.start, p.end) + 1)));
  }
  const next = standing.sort((a,b) => a.start.localeCompare(b.start)).map(p => ({
    ...p, remaining: remaining(p, chosen), reference: remaining(p, catalog),
  }));
  return { label, unit, catalog, learned, chosen, useMeasured, learnedError, catalogError,
    count: rows.length, tested: scored.length, recent: recent.length,
    low: learned === null ? null : recent[0], high: learned === null ? null : recent[recent.length - 1],
    replay: replay.reverse(), next };
}

export function fieldReview(today: string, items: ReviewItem[], fields: Field[], picks: Harvest[],
  layout: FieldLayout = { quadrants: {} }) {
  const catalog = new Map(items.map(i => [i.id,i]));
  const grouped = new Map<string, Harvest[]>();
  const seen = new Set<string>();
  for (const p of picks) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const list = grouped.get(p.planting_id) ?? [];
    list.push(p);
    grouped.set(p.planting_id, list);
  }
  const groups = new Map<string,Group>();
  const excluded = { details: 0, records: 0, units: 0, planned: 0 };
  const used = new Set<string>();
  const last = addDays(today, 83);
  for (const f of fields) {
    if (used.has(f.id)) continue;
    used.add(f.id);
    const completed = f.status === "terminated";
    const start = f.harvest_start, end = f.harvest_end;
    const through = f.termination_date && end && f.termination_date < end ? f.termination_date : end;
    if (!completed && ((start && start > last) || (through && through < today))) continue;
    if (f.status === "planned" && !isBackup(f)) excluded.planned++;
    if (!completed && !["growing","planted","harvesting"].includes(f.status ?? "")) continue;
    const item = catalog.get(f.item_id ?? "");
    const site = f.location_place?.trim();
    const size = f.harvest_size ?? "full";
    // A historical planting without its own length cannot inherit a later map.
    const feet = plantingRowFeet(f, completed ? { quadrants: {} } : layout);
    const closed = f.termination_date || end;
    if (!item || !site || !feet || !Number.isFinite(feet) || feet <= 0 || !start || !end ||
        !through || through < start || !closed || (completed && (closed < end || closed >= today))) {
      excluded.details++;
      continue;
    }
    const records = grouped.get(f.id) ?? [];
    if ((completed && !records.length) || records.some(r => !isMeasuredHarvest(r) ||
        !r.harvested_on || r.harvested_on < start || r.harvested_on > through || r.harvested_on > today ||
        !Number.isFinite(Number(r.quantity)) || Number(r.quantity) <= 0)) {
      excluded.records++;
      continue;
    }
    const configured = pack(item.yield_unit);
    const unit = pack(records[0]?.unit) || configured || (!item.unit_type?.includes(",") ? pack(item.unit_type) : "");
    if (!unit || unit.includes(",") || records.some(r => pack(r.unit) !== unit)) {
      excluded.units++;
      continue;
    }
    const variety = f.variety?.trim() || "Variety unrecorded";
    const key = JSON.stringify([item.id,site,size,variety.toLowerCase(),unit]);
    const rate = Number(item.yield_per_row_ft);
    const group: Group = groups.get(key) ?? {
      label: [item.name, site, variety, size].join(" · "), unit,
      catalog: configured === unit && Number.isFinite(rate) && rate > 0 ? rate : null,
      rows: [], standing: [],
    };
    const total = records.reduce((n,r) => n + Number(r.quantity), 0);
    if (completed) group.rows.push({ start, closed, feet, actual: total });
    else group.standing.push({ start, end, through, feet, picked: total });
    groups.set(key, group);
  }
  const crops = [...groups.values()].map(g => evaluate(g, today)).sort((a,b) =>
    Number(b.useMeasured) - Number(a.useMeasured) || b.next.length - a.next.length ||
    b.count - a.count || a.label.localeCompare(b.label) || a.unit.localeCompare(b.unit));
  return { crops, excluded };
}
