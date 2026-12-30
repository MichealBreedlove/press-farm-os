import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { sizeFromTarget } from "@/lib/planting-calendar/supply";
import { planDemand, type RequestLine, type Demand } from "./demand";
import { portion, rates, WEEKS, type Supply, type Catalog, type Micro } from "./supply";
import type { ValueReport } from "./finance";
import type { SuccessionData } from "./succession";
import type { Outlook } from "@/lib/operations/weather";
import { firstCheck, recentRequests, type PackHistory } from "./readiness";

export type PlanningData = {
  /** Rehearse assignments locally without contacting the scheduling API. */
  demo?: boolean;
  /** Remaining harvest lines are kept separate from the full demand model. */
  openBookings?: RequestLine[];
  skippedUpcoming?: number;
  /** Existing field plantings and sowing windows. Null means the read failed. */
  sowingWindows?: {itemId:string;from:string;to:string}[] | null;
  today: string; kitchens: Record<string, string>; items: Catalog[]; crops: Micro[]; windows: Supply[];
  forecast: Demand[]; bookings: RequestLine[]; skipped: number;
  score: ReturnType<typeof planDemand>["score"]; value: ValueReport | null;
  succession?: SuccessionData; packHistory?: PackHistory; weather?: Outlook[];
};
export function predictions(lines: RequestLine[], today: string) {
  return {
    ...planDemand(lines, today, WEEKS),
    packHistory: recentRequests(lines, today),
    bookings: lines.filter(l => l.day >= today && l.day < addDays(today, WEEKS * 7)),
  };
}

export type Balance = {
  id: string; item: Catalog; unit: string; week: number; start: string; end: string;
  demand: Demand[]; bookings: RequestLine[]; need: number; booked: number;
  supply: number | null; reasons: string[]; by: string; status: "Check" | "Short" | "Extra" | "Even";
  measured?: Supply["measured"];
};

export const keyFor = (itemId: string, unit: string) => itemId + "/" + unit;
export function statusFor(need: number, supply: number | null): Balance["status"] {
  if (supply == null) return "Check";
  return Math.abs(need - supply) < 1e-8 ? "Even" : need > supply ? "Short" : "Extra";
}

// A manager can count a pack in the field even without a configured yield.
// Keep this trial in the open screen and replace the week's estimate, never add to it.
export function trySupply(row: Balance, amount: string | undefined): Balance {
  if (!amount || !/^(?:\d{1,7}(?:\.\d{0,3})?|\.\d{1,3})$/.test(amount)) return row;
  const supply = Number(amount);
  return { ...row, supply, status: statusFor(row.need, supply) };
}

/** Always reconcile the farm once, across kitchens. A UI filter must never release stock. */
export function balances(data: PlanningData, week: number): Balance[] {
  const { today, windows } = data;
  const start = addDays(today, week * 7), end = addDays(start, 6);
  const entries = new Map<string, Demand[]>();
  const slots = new Map<string, Set<string>>();
  function register(item: string, unit: string) {
    if (!slots.has(item)) slots.set(item, new Set());
    slots.get(item)!.add(unit);
  }
  for (const d of data.forecast) {
    if (d.week !== week) continue;
    register(d.itemId, d.unit);
    const key = keyFor(d.itemId, d.unit);
    if (!entries.has(key)) entries.set(key, []);
    entries.get(key)!.push(d);
  }
  // Single-pack surplus with no forecast belongs here too. Alternative packs
  // without demand stay together on the harvest panel.
  const sourcesByItem = new Map<string, Supply[]>();
  for (const w of windows) {
    if (!w.itemId || (w.start && w.start > end) || (w.end && w.end < start)) continue;
    const matching = sourcesByItem.get(w.itemId) ?? [];
    matching.push(w);
    sourcesByItem.set(w.itemId, matching);
    const units = Object.keys(w.yields);
    if (w.itemId && units.length === 1 && portion(w, today, start, end) > 0) register(w.itemId, units[0]);
  }

  const bookingsByPack = new Map<string, RequestLine[]>();
  for (const b of data.bookings) {
    if (b.day < start || b.day > end) continue;
    const pack = keyFor(b.itemId, b.unit);
    const matching = bookingsByPack.get(pack) ?? [];
    matching.push(b);
    bookingsByPack.set(pack, matching);
  }
  const rows: Balance[] = [];
  for (const item of data.items) {
    const units = slots.get(item.id);
    if (!units) continue;
    const sources = sourcesByItem.get(item.id) ?? [];
    for (const unit of units) {
      const id = keyFor(item.id, unit);
      const demand = entries.get(id) ?? [];
      const bookings = (bookingsByPack.get(id) ?? [])
        .sort((a, b) => a.day.localeCompare(b.day));
      const by = bookings[0]?.day ?? start;
      const need = demand.reduce((s, d) => s + d.estimate, 0);
      const booked = demand.reduce((s, d) => s + d.booked, 0);
      const reasons = new Set<string>();
      let total: number | null = null;
      let unknown = false;
      for (const w of sources) {
        if (w.check) { reasons.add(w.check); unknown = true; continue; }
        if (w.yields[unit] == null) continue;
        const share = portion(w, today, start, end);
        if (share === 0) continue;
        if (Object.keys(w.yields).filter(u => units.has(u)).length > 1) {
          reasons.add("Divide the same trays between pack sizes before comparing.");
          unknown = true;
          continue;
        }
        total = (total ?? 0) + w.yields[unit] * share;
      }
      if (total == null && !unknown) reasons.add(sources.length ? "Check the pack size or harvest date." : "No matching harvest recorded for this week.");
      if (unknown) total = null;
      // A short week can still be on time. Flag timing only if useful supply
      // is expected after an uncovered booking, in the same selling unit.
      if (total != null && bookings.length) {
        const deadline = firstCheck(bookings, sources, today, start, unit, total);
        const usable = deadline?.wholePacks ? Math.floor(total + 1e-8) : total;
        if (deadline?.gap && deadline.available != null && usable > deadline.available + 1e-8) {
          reasons.add("Check timing. The harvest may fall after a booked delivery.");
        }
      }
      if (item.seasonal_months?.length && !item.seasonal_months.includes(Number(by.slice(5, 7)))) reasons.add("Outside the usual harvest months.");
      if (demand.some(d => d.variant)) reasons.add("Confirm the requested size, color or variety. Supply is for the whole crop.");
      if (item.is_archived) reasons.add("Archived item. Check the replacement before planning.");
      // Multiple locations can grow the same item. Do not prefill a site-specific
      // rate for a mixed plan or for a different pack.
      const measured = sources.length === 1 && sources[0].measured?.unit === unit ? sources[0].measured : undefined;
      rows.push({ id, item, unit, week, start, end, demand, bookings, need, booked, by, supply: total, measured, reasons: [...reasons], status: statusFor(need, total) });
    }
  }
  return rows.sort((a, b) => Number(b.booked > 0) - Number(a.booked > 0) ||
    Number(b.status === "Short") - Number(a.status === "Short") || a.by.localeCompare(b.by) ||
    a.item.name.localeCompare(b.item.name) || a.unit.localeCompare(b.unit));
}

export type Recipe = {
  method: "trays" | "row ft"; rate: number | null; days: number | null;
  harvestDays: number | null; note: string;
};
export function recipe(row: Balance, crops: Micro[]): Recipe {
  const { item, unit } = row;
  const linked = crops.filter(c => c.item_id === item.id && c.is_active);
  if (linked.length || item.category === "micros_leaves") {
    const crop = linked.length === 1 ? linked[0] : null;
    return { method: "trays", rate: crop ? rates(crop)[unit] ?? null : null, days: crop?.ideal_harvest_day ?? null,
      harvestDays: 7, note: crop ? "One batch per week. Check the existing tray plan before sowing." : "No unique active tray recipe. Enter a yield and growing time." };
  }
  const baby = row.demand.some(d => /\bsize baby\b/i.test(d.variant));
  const mixed = baby && row.demand.some(d => !/\bsize baby\b/i.test(d.variant));
  const maturity = mixed ? null : baby ? item.days_to_maturity_baby : item.days_to_maturity;
  const transplant = item.sow_method === "transplant";
  const lead = transplant ? (item.indoor_start_weeks ? item.indoor_start_weeks * 7 : null) : 0;
  const days = maturity && lead != null && item.sow_method ? maturity + lead : null;
  const rate = item.yield_unit?.toLowerCase() === unit ? item.yield_per_row_ft : null;
  // A pack-wide availability estimate does not prove that a culinary selection
  // (e.g. one colour or variety) can be grown at the same rate.
  const sameSize = row.demand.every(d => !d.variant || /^size (baby|full)$/i.test(d.variant));
  const history = row.measured && !mixed && !rate && sameSize && row.measured.size === (baby ? "baby" : "full")
    ? row.measured : null;
  return { method: "row ft", rate: history?.perFoot ?? rate,
    days, harvestDays: item.harvest_window_days,
    note: (history ? "Yield is the median of " + history.plantings + " finished plantings. Check the site and variety before sowing. " : "") +
      (mixed ? "Check the combined growing time for baby and full-size requests." :
        "Use total days from sowing to first harvest, including any time in trays.") };
}

export function sowings(first: string, unit: string, target: number, weeks: number, r: Recipe) {
  const { days, rate, harvestDays, method } = r;
  if (!days || days <= 0 || days > 1095 || !Number.isInteger(days) || !rate || rate <= 0 ||
    !harvestDays || harvestDays <= 0 || harvestDays > 730 || !Number.isInteger(harvestDays) ||
    !Number.isInteger(weeks) || weeks < 1 || weeks > WEEKS || !Number.isFinite(target) || target <= 0 ||
    !Number.isFinite(rate) || !Number.isSafeInteger(Math.ceil(target * weeks / rate))) return [];
  const cycle = method === "trays" ? 7 : harvestDays;
  // Each calendar entry keeps its full picking window. Match harvests()'s
  // daily yield even when demand ends partway through the last window.
  const plan = sizeFromTarget({ yield_per_row_ft: rate, yield_unit: unit, harvest_window_days: cycle },
    { perWeek: target, weeks });
  if (!plan) return [];
  const runs = [];
  for (let i = 0; i < plan.sowings; i++) {
    const harvest = addDays(first, i * plan.everyDays);
    runs.push({ sow: addDays(harvest, -days), harvest, amount: plan.feetPerSowing });
  }
  return runs;
}

export function extendedHarvest(first: string, weeks: number, duration: number) {
  const wanted = weeks * 7;
  const extra = Math.ceil(wanted / duration) * duration - wanted;
  if (extra <= 0) return null;
  return "The last picking window extends " + extra + (extra === 1 ? " day" : " days") +
    " past your target. Allow for extra produce and keep the row through " + addDays(first, wanted + extra - 1) + ".";
}

export function weekOf(today: string, day: string) {
  return Math.floor(daysBetween(today, day) / 7);
}
