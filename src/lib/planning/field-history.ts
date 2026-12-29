import { plantingRowFeet } from "@/lib/planting-calendar/supply";
import { isMeasuredHarvest } from "@/lib/yield-capture/measurement";
import type { Field, Picked } from "./supply";

export type MeasuredRate = { unit: string; perFoot: number; plantings: number; size: "full" | "baby" };

function key(p: Field) {
  return JSON.stringify([p.item_id, p.location_place, p.harvest_size ?? "full", p.variety?.trim().toLowerCase() ?? ""]);
}

/** Learn from finished rows, never from seed quantities, automatic checkoffs or
 * default row lengths. Multiple picks of a single planting are one observation.
 * A different site, variety, size or packing unit is a different observation.
 * Return a lookup so the source rows and notes never reach the browser.
 */
export function measuredRates(today: string, fields: Field[], picks: Map<string, Picked[]>) {
  const observations = new Map<string, Map<string, number[]>>();
  const seen = new Set<string>();
  for (const p of fields) {
    const start = p.harvest_start, end = p.harvest_end;
    if (seen.has(p.id) || !p.item_id || !p.location_place || p.status !== "terminated" ||
      !start || !end || end < start || end >= today ||
      (p.termination_date && (p.termination_date < end || p.termination_date >= today))) continue;
    const feet = plantingRowFeet(p, { quadrants: {} });
    if (!feet || !Number.isFinite(feet) || feet <= 0) continue;
    const records = picks.get(p.id) ?? [];
    const unit = records[0]?.unit?.trim().toLowerCase();
    if (!unit || records.some(r =>
      !isMeasuredHarvest(r) ||
      !r.harvested_on || r.harvested_on < start || r.harvested_on > end ||
      r.unit?.trim().toLowerCase() !== unit || !(Number(r.quantity) > 0)
    )) continue;
    const rate = records.reduce((n, r) => n + Number(r.quantity), 0) / feet;
    if (!Number.isFinite(rate)) continue;
    seen.add(p.id);
    const id = key(p);
    const packs = observations.get(id) ?? new Map<string, number[]>();
    const values = packs.get(unit) ?? [];
    values.push(rate);
    packs.set(unit, values);
    observations.set(id, packs);
  }

  // The observation sets are fixed after collection. Sort once per cohort, even on large maps.
  const sorted = new WeakSet<number[]>();
  return (p: Field, requestedUnit: string | undefined): MeasuredRate | undefined => {
    const packs = observations.get(key(p));
    if (!packs || (!requestedUnit && packs.size !== 1)) return;
    const unit = requestedUnit || [...packs.keys()][0];
    const rates = packs.get(unit);
    if (!rates || rates.length < 3) return;
    if (!sorted.has(rates)) {
      rates.sort((a,b) => a-b);
      sorted.add(rates);
    }
    const middle = Math.floor(rates.length / 2);
    const perFoot = rates.length % 2 ? rates[middle] : (rates[middle - 1] + rates[middle]) / 2;
    return { unit, perFoot, plantings: rates.length, size: p.harvest_size ?? "full" };
  };
}
