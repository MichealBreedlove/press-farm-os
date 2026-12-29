import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { microgreenWindows } from "@/lib/forecasting/compute";
import type { ForecastMicrogreenBatchRow, ForecastMicrogreenCropRow } from "@/lib/forecasting/types";
import { plantingRowFeet } from "@/lib/planting-calendar/supply";
import { isBackup, type FieldLayout } from "@/lib/planting-calendar/layout";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { isMeasuredHarvest } from "@/lib/yield-capture/measurement";
import { measuredRates, type MeasuredRate } from "./field-history";

export const WEEKS = 12;
export type Catalog = {
  id: string; name: string; category: string; unit_type: string | null;
  seasonal_months: number[] | null; days_to_maturity: number | null;
  days_to_maturity_baby: number | null; sow_method: string | null;
  indoor_start_weeks: number | null; harvest_window_days: number | null;
  yield_per_row_ft: number | null; yield_unit: string | null; is_archived: boolean;
};
export type Micro = ForecastMicrogreenCropRow & { item_id: string | null; is_active: boolean };
export type Field = Pick<PlantingRow, "id" | "crop_name" | "item_id" | "variety" | "status" |
  "harvest_start" | "harvest_end" | "termination_date" | "bed_feet" | "quantity" |
  "quantity_unit" | "location_quadrant" | "location_rows" | "harvest_size"> & { location_place?: string | null };
export type Picked = {
  planting_id: string; quantity: number; unit: string;
  source?: string | null; notes?: string | null; harvested_on?: string | null; field_estimate?: boolean | null;
};
export type Tray = { id: string; batch_id: string; status: string; terminated_at: string | null };

export type Supply = {
  source: "Field" | "Microgreens";
  name: string; itemId: string | null; start: string | null; end: string | null;
  // Estimated remaining output. Units on a tray are alternative packing choices.
  yields: Record<string, number>;
  ready: string | null; note: string; check: string | null;
  site?: string | null;
  measured?: MeasuredRate;
  /** Matching field history for comparison when the configured rate takes priority. */
  reference?: MeasuredRate;
};

export function rates(crop: Micro) {
  return Object.fromEntries(Object.entries(crop.yield_per_tray ?? {})
    .filter(([, n]) => Number(n) > 0 && Number.isFinite(Number(n)))
    .map(([u, n]) => [u.toLowerCase(), Number(n)] as const));
}

export function harvests(today: string, items: Catalog[], fields: Field[], layout: FieldLayout,
  picks: Picked[], crops: Micro[], batches: ForecastMicrogreenBatchRow[], trays: Tray[], used: Set<string>) {
  const last = addDays(today, WEEKS * 7 - 1);
  const catalog = new Map(items.map(i => [i.id, i]));
  const windows: Supply[] = [];
  const picked = new Map<string, Picked[]>();
  for (const p of picks) {
    const group = picked.get(p.planting_id) ?? [];
    group.push(p);
    picked.set(p.planting_id, group);
  }
  const learned = measuredRates(today, fields, picked);
  for (const p of fields) {
    if (!["planted", "growing", "harvesting", "planned"].includes(p.status ?? "")) continue;
    if (p.status === "planned" && isBackup(p)) continue;
    const item = catalog.get(p.item_id ?? "");
    const start = p.harvest_start;
    const plannedEnd = p.harvest_end ?? (start && item?.harvest_window_days
      ? addDays(start, item.harvest_window_days - 1) : null);
    const end = p.termination_date && plannedEnd && p.termination_date < plannedEnd ? p.termination_date : plannedEnd;
    if ((start && start > last) || (end && end < today) || (p.termination_date && p.termination_date < today)) continue;
    const feet = plantingRowFeet(p, layout);
    const configured = item?.yield_unit?.trim().toLowerCase();
    const observed = learned(p, configured);
    const measured = Number(item?.yield_per_row_ft) > 0 ? undefined : observed;
    const unit = configured || measured?.unit;
    const rate = measured?.perFoot ?? Number(item?.yield_per_row_ft);
    const records = picked.get(p.id) ?? [];
    const yields: Record<string, number> = {};
    let check: string | null = null;
    if (!item) check = "Link this planting to a catalog item.";
    else if (!start || !end || !plannedEnd || end < start) check = "Check the harvest dates.";
    else if (p.status === "planned") check = "Planned only. Confirm planting before counting it.";
    else if (!feet) check = "Add the planted row length.";
    else if (!unit || !(rate > 0)) check = "Enter yield per row foot and the packing unit in Items.";
    else if (records.some(r => r.unit?.toLowerCase() !== unit)) check = "Picks use another unit. Verify what remains.";
    else if (records.some(r => r.field_estimate === true || (r.source === "pick" && !isMeasuredHarvest(r)))) check = "Confirm the amount already picked before using the remaining yield.";
    else {
      // Earlier picks cap the balance. Unpicked past days are not rolled into future weeks.
      const daily = rate * feet / (daysBetween(start, plannedEnd) + 1);
      const left = rate * feet - records.reduce((n, r) => n + Number(r.quantity), 0);
      yields[unit] = Math.max(0, Math.min(left, daily * (daysBetween(start > today ? start : today, end) + 1)));
    }
    windows.push({
      source: "Field", itemId: item?.id ?? null, name: p.crop_name, start, end, ready: null, yields, check, measured,
      site: p.location_place, reference: measured ? undefined : observed,
      note: [p.location_place, p.variety, p.harvest_size, p.status, feet ? feet + " row ft" : ""].filter(Boolean).join(" · "),
    });
  }

  const active = new Map<string, Tray[]>();
  for (const tray of trays) {
    if (tray.terminated_at || ["lost", "terminated"].includes(tray.status)) continue;
    const group = active.get(tray.batch_id) ?? [];
    group.push(tray);
    active.set(tray.batch_id, group);
  }
  const byId = new Map(crops.map(c => [c.id, c]));
  for (const w of microgreenWindows(batches, crops)) {
    const live = active.get(w.batchId);
    if (!live?.length || w.windowOpen > last) continue;
    const crop = byId.get(w.cropId)!;
    const available = live.filter(tray => !used.has(tray.id) && tray.status !== "harvesting");
    const known = catalog.has(crop.item_id ?? "");
    const ready = [w.readyOn, w.windowOpen, today].sort()[2];
    const yields: Record<string, number> = {};
    let check: string | null = null;
    if (ready > w.windowClose) check = "Past the harvest window or dates conflict. Check trays.";
    else if (!available.length) check = "Picking started. Verify the remaining amount.";
    else {
      for (const [unit, rate] of Object.entries(rates(crop))) yields[unit] = available.length * rate;
      if (!Object.keys(yields).length) check = "Enter yield per tray.";
    }
    if (!known) check = [check, "Link this crop to a catalog item."].filter(Boolean).join(" ");
    windows.push({
      source: "Microgreens", name: w.name, itemId: known ? crop.item_id : null,
      start: w.windowOpen, end: w.windowClose, ready, yields, check,
      note: live.length + " active " + (live.length === 1 ? "tray" : "trays") +
        (available.length < live.length ? " · " + (live.length - available.length) + " already in use, excluded" : "") +
        " · sown " + w.seededOn,
    });
  }
  return windows.sort((a, b) => (a.start ?? "z").localeCompare(b.start ?? "z"));
}

/** A tray is counted on one date only. Row yield is distributed over the remaining window. */
export function portion(w: Supply, today: string, start: string, end: string) {
  if (!w.start || !w.end || w.end < start || w.start > end) return 0;
  if (w.ready) return w.ready >= start && w.ready <= end ? 1 : 0;
  const first = w.start > today ? w.start : today;
  const a = first > start ? first : start;
  const b = w.end < end ? w.end : end;
  return a > b ? 0 : (daysBetween(a, b) + 1) / (daysBetween(first, w.end) + 1);
}
