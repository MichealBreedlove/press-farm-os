/**
 * Planting calendar — the seed order from the plan (build 5). For every crop
 * and variety that is planned but not yet sown: how much seed those plantings
 * take, what is on hand, and what is short.
 *
 * The need is counted in SEEDS: feet of row × the crop's seeds per foot for
 * a direct sowing, cells × seeds per cell for a tray start (both from the
 * catalog item, build 4). Seed on hand is counted in whatever the lot was
 * entered in — packets, ounces, grams, cups, seeds. Only "seeds" can be set
 * against the need; for every other unit the list shows both figures and the
 * farm decides. Nothing converts ounces to seeds without a seeds-per-ounce
 * figure, and there is none on record.
 * Pure; tested in tests/lib/planting-seed-order.test.ts.
 */

import { hasTrayStage, isIsoDate, plantingLabel, plantingWhereShort } from "./compute";
import type { GrowingDefaults } from "./growing";
import { isBackup, type FieldLayout } from "./layout";
import { plantingRowFeet } from "./supply";
import type { DateSpan, PlantingRow } from "./types";
import { seedLabelKey as norm } from "@/lib/seed-lots";
import { amountLabel, csvCell } from "./view";

const positive = (n: number | null | undefined): number | null => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);

/** "128-cell trays" → 128. The tray size is only ever written in a planting's notes. */
export function cellsPerTrayFromText(text: string | null | undefined): number | null {
  const m = /(\d{2,3})\s*-?\s*cells?\b/i.exec(text ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 6 && n <= 512 ? n : null;
}

export const LOGGED_REASON = "seed use already logged";
export type SeedNeedReason =
  | typeof LOGGED_REASON
  | "no catalog item"
  | "no seeds per cell on the crop"
  | "no seeds per foot on the crop"
  | "no plant count on the planting"
  | "no feet of row on the planting";

export type SeedNeed = { seeds: number; reason: null } | { seeds: null; reason: SeedNeedReason };

type SeedNumbers = Pick<GrowingDefaults, "seeds_per_row_ft" | "seeds_per_cell">;

/**
 * Seeds one planting takes. A tray start needs its cell count — an amount in
 * plants, or in trays with the tray size in the notes ("2 trays", "128-cell
 * trays") — times the crop's seeds per cell. A direct sowing needs its feet
 * of row times the crop's seeds per foot. Rounded up to a whole seed.
 */
export function seedNeedFor(p: PlantingRow, g: SeedNumbers | null, layout: FieldLayout): SeedNeed {
  if (!g) return { seeds: null, reason: "no catalog item" };
  if (hasTrayStage(p)) {
    const perCell = positive(g.seeds_per_cell);
    if (!perCell) return { seeds: null, reason: "no seeds per cell on the crop" };
    const qty = positive(p.quantity);
    const perTray = cellsPerTrayFromText(p.notes);
    const cells = !qty ? null : p.quantity_unit === "plants" ? qty : p.quantity_unit === "trays" && perTray ? qty * perTray : null;
    if (!cells) return { seeds: null, reason: "no plant count on the planting" };
    return { seeds: Math.ceil(cells * perCell - 1e-9), reason: null };
  }
  const perFoot = positive(g.seeds_per_row_ft);
  if (!perFoot) return { seeds: null, reason: "no seeds per foot on the crop" };
  const feet = plantingRowFeet(p, layout);
  if (!feet) return { seeds: null, reason: "no feet of row on the planting" };
  return { seeds: Math.ceil(feet * perFoot - 1e-9), reason: null };
}

/** A lot of seed on the shelf. */
export interface SeedLot {
  name?: string;
  checkDelivery?: boolean;
  id: string;
  itemId: string | null;
  variety: string | null;
  onHand: number;
  unit: string;
  status: string | null;
  packedForYear: number | null;
  /** Seeds in one of the lot's unit (seeds per gram…); null = not known. */
  seedsPerUnit?: number | null;
}

/** A lot's seed as a count: its amount when it is kept in seeds, else amount × seeds in each unit. Null when that is not known. */
export function lotSeeds(lot: Pick<SeedLot, "onHand" | "unit" | "seedsPerUnit">): number | null {
  if (seedUnit(lot.unit) === "seeds") return lot.onHand;
  const each = positive(lot.seedsPerUnit);
  return each ? lot.onHand * each : null;
}

/** A planting's seed log entry (a `seed_sowings` row tied to it), as the calendar shows it. */
export interface PlantingSeedLog {
  planting_id: string;
  seed_id: string;
  amount_used: number;
  sown_on: string;
}

/** "Packets" and "packet", "lbs" and "lb" are one unit. */
export function seedUnit(unit: string | null | undefined): string {
  const u = (unit ?? "").trim().toLowerCase();
  if (u === "packet" || u === "packets" || u === "pkt" || u === "pkts") return "packets";
  if (u === "seed" || u === "seeds") return "seeds";
  if (u === "cup" || u === "cups") return "cups";
  if (u === "lb" || u === "lbs" || u === "pound" || u === "pounds") return "lb";
  if (u === "gram" || u === "grams") return "g";
  if (u === "ounce" || u === "ounces") return "oz";
  return u || "units";
}

/** Only the schedule fields needed to prepare seed. Free-text notes stay on the server. */
export interface SowingDetail {
  id:string;
  name:string;
  date:string;
  transplant:string | null;
  where:string | null;
  target:string | null;
  starts:number | null;
  /** Explicit planned field space for counted starts, separate from direct sowing. */
  transplantFeet?:number | null;
  feet:number | null;
  seeds:number | null;
  reason:SeedNeedReason | null;
}

export interface SeedOrderLine {
  sowings?: SowingDetail[];
  stockReview?: string;
  assigned?: { id:string; label:string; review?:string };
  key: string;
  itemId: string | null;
  crop: string;
  variety: string | null;
  /** Planned plantings counted on this line. */
  plantingIds: string[];
  /** The first day any of them is sown. */
  earliestSow: string;
  /** Seeds the plantings that could be worked out take, in all. */
  seedsNeeded: number;
  /** Plantings on the line whose need could not be worked out. */
  uncounted: { plantingId: string; label: string; reason: SeedNeedReason }[];
  /** Active seed remaining after earlier variety reservations, by unit. */
  onHand: { unit: string; amount: number; lots: number }[];
  /** That seed as a count, when every lot is kept in seeds or says how many seeds are in each unit; null otherwise. */
  onHandSeeds: number | null;
  /** Manual checks only. A similar label never changes a lot assignment. */
  lotChecks?: { id:string; label:string; reason:string }[];
  /** Other varieties of the same crop on the shelf. */
  otherVarieties: number;
  /**
   * Seeds short — only when everything on hand can be counted in seeds (kept
   * in seeds, or with seeds-in-each-unit entered; or nothing is on hand) and
   * something was worked out. Null = compare by hand.
   */
  toOrder: number | null;
}

/**
 * The order list: one line per crop and variety with a planting that is
 * planned, not yet sown, and sown from seed inside `range` (plantings bought
 * in as plants have no sow date and need no seed). Lines are in the order
 * their first sowing comes up.
 */
export function seedOrderList(
  plantings: PlantingRow[],
  crops: Map<string, SeedNumbers & { name: string }>,
  lots: SeedLot[],
  layout: FieldLayout,
  range: DateSpan,
  logged: ReadonlySet<string> = new Set(),
): SeedOrderLine[] {
  const lines = new Map<string, SeedOrderLine>();
  for (const p of plantings) {
    if ((p.status ?? "planned") !== "planned" || !isIsoDate(p.sow_date) || isBackup(p)) continue;
    if (p.sow_date < range.start || p.sow_date > range.end) continue;
    const crop = p.item_id ? crops.get(p.item_id) : undefined;
    const key = JSON.stringify([p.item_id ?? "name:"+norm(p.crop_name),norm(p.variety),p.seed_id || null]);
    const line: SeedOrderLine =
      lines.get(key) ??
      ({
        key,
        itemId: p.item_id,
        crop: crop?.name ?? p.crop_name.trim(),
        variety: p.variety?.trim() || null,
        plantingIds: [],
        sowings: [],
        ...(p.seed_id ? { assigned:{id:p.seed_id,label:"Selected seed lot"} } : {}),
        earliestSow: p.sow_date,
        seedsNeeded: 0,
        uncounted: [],
        onHand: [],
        onHandSeeds: 0,
        otherVarieties: 0,
        toOrder: null,
      } satisfies SeedOrderLine);
    line.plantingIds.push(p.id);
    if (p.sow_date < line.earliestSow) line.earliestSow = p.sow_date;
    const tray = hasTrayStage(p);
    const target = positive(p.quantity);
    // Usage has already reduced seeds_with_on_hand. A manual log may only
    // cover part of the work, so keep the planting visible for review.
    const need:SeedNeed = logged.has(p.id) ? {seeds:null,reason:LOGGED_REASON}
      : seedNeedFor(p, crop ?? null, layout);
    line.sowings!.push({
      id:p.id, name:p.crop_name.trim(), date:p.sow_date, where:plantingWhereShort(p),
      transplant:tray ? p.transplant_date : null,
      starts:tray && p.quantity_unit==="plants" ? target : null,
      ...(tray && p.quantity_unit==="plants" && positive(p.bed_feet) ?
        {transplantFeet:positive(plantingRowFeet(p,layout))} : {}),
      feet:tray ? null : positive(plantingRowFeet(p,layout)),
      target:target && p.quantity_unit ? amountLabel(target,p.quantity_unit) : null,
      seeds:need.seeds, reason:need.reason,
    });
    if (need.seeds !== null) line.seedsNeeded += need.seeds;
    else line.uncounted.push({ plantingId: p.id, label: plantingLabel(p), reason: need.reason });
    lines.set(key, line);
  }

  // "low" lots still have seed in them; used-up and discarded ones do not count.
  const active = lots.filter((lot) => lot.status !== "exhausted" && lot.status !== "discarded" && lot.onHand > 0);
  const remaining = new Map(active.map(lot => [lot.id, lot.onHand]));
  const uncertain = new Set<string>();
  const allocationOrder = [...lines.values()].sort((a, b) =>
    Number(!!b.assigned) - Number(!!a.assigned) ||
    Number(Boolean(b.variety)) - Number(Boolean(a.variety)) ||
    a.earliestSow.localeCompare(b.earliestSow) || a.key.localeCompare(b.key));
  for (const line of allocationOrder) {
    line.sowings?.sort((a,b)=>a.date.localeCompare(b.date) || (a.where??"").localeCompare(b.where??"","en",{numeric:true}) || a.id.localeCompare(b.id));
    if (!line.itemId) {
      if (line.assigned) line.assigned.review="Link the crop before counting this lot.";
      continue;
    }
    const ofCrop = active.filter((lot) => lot.itemId === line.itemId);
    // A planting with no variety named can be sown from any lot of the crop.
    let eligible = line.variety ? ofCrop.filter((lot) => norm(lot.variety) === norm(line.variety)) : ofCrop;
    if (line.assigned) {
      const chosen = active.find(l=>l.id===line.assigned!.id);
      if (!chosen) line.assigned.review="Selected lot unavailable. Check the packet or choose another lot.";
      else {
        line.assigned.label=chosen.name || chosen.variety || "Selected seed lot";
        if (!eligible.includes(chosen)) {
          line.assigned.review="Check the selected lot against the planned crop and variety.";
          if (line.sowings?.some(s=>s.reason!==LOGGED_REASON)) uncertain.add(chosen.id);
        } else if (chosen.checkDelivery) line.assigned.review="Check delivery of the selected lot.";
      }
      eligible=eligible.filter(l=>l.id===line.assigned!.id);
    }
    const matching = eligible.map(lot => ({ ...lot, onHand: remaining.get(lot.id) ?? 0 })).filter(lot => lot.onHand > 0);
    line.otherVarieties = line.variety ? new Set(ofCrop.filter((lot) => norm(lot.variety)!==norm(line.variety)).map((lot) => norm(lot.variety))).size : 0;
    const byUnit = new Map<string, { unit: string; amount: number; lots: number }>();
    for (const lot of matching) {
      const unit = seedUnit(lot.unit);
      const entry = byUnit.get(unit) ?? { unit, amount: 0, lots: 0 };
      entry.amount += lot.onHand;
      entry.lots += 1;
      byUnit.set(unit, entry);
    }
    line.onHand = Array.from(byUnit.values()).sort((a, b) => a.unit.localeCompare(b.unit));
    const counts = matching.map(lotSeeds);
    line.onHandSeeds = !eligible.some(lot => uncertain.has(lot.id)) && counts.every((n) => n !== null) ? counts.reduce<number>((sum, n) => sum + (n ?? 0), 0) : null;
    // Reserve known demand from eligible lots, including separate variety
    // reservations before the flexible pool. Unknown conversions or sowings
    // make the remaining inventory uncertain; do not claim a known surplus.
    let demand = line.seedsNeeded;
    const incomplete=line.uncounted.some(u=>u.reason!==LOGGED_REASON);
    if (incomplete || (line.onHandSeeds === null && demand > 0)) {
      for (const lot of matching) uncertain.add(lot.id);
    }
    for (const lot of matching) {
      const count = lotSeeds(lot);
      if (count === null) {
        // Unknown conversions are not safe to allocate numerically.
        continue;
      }
      const used = incomplete ? count : Math.min(demand, count);
      remaining.set(lot.id, Math.max(0, lot.onHand - (count > 0 ? used / count * lot.onHand : 0)));
      demand -= Math.min(demand, count);
    }
  }
  for (const line of lines.values()) {
    if (line.assigned && !line.assigned.review && line.seedsNeeded>0 &&
        (line.onHandSeeds===null || line.seedsNeeded-line.onHandSeeds>1e-9)) {
      line.assigned.review="Check the selected lot before using another packet.";
    }
    if (line.assigned?.review) line.onHandSeeds=null;
    if (!line.uncounted.length && line.seedsNeeded > 0 && line.onHandSeeds !== null) {
      line.toOrder = Math.max(0, Math.ceil(line.seedsNeeded - line.onHandSeeds - 1e-9));
    }
  }
  return Array.from(lines.values()).sort((a, b) => a.earliestSow.localeCompare(b.earliestSow) || a.crop.localeCompare(b.crop) || norm(a.variety).localeCompare(norm(b.variety)));
}

/** "7.7 oz + 2 packets", or "none". */
export function onHandText(onHand: SeedOrderLine["onHand"]): string {
  if (onHand.length === 0) return "none";
  return onHand.map((h) => `${Number(h.amount.toFixed(2))} ${h.unit}`).join(" + ");
}

/** The order list as CSV, one row per crop and variety. */
export function seedOrderCsv(lines: SeedOrderLine[]): string {
  const head = ["Crop", "Variety", "First sowing", "Plantings", "Seeds needed", "Not worked out", "On hand", "Seeds to order"];
  const rows = lines.map((l) => [
    l.crop,
    l.variety ?? "",
    l.earliestSow,
    l.plantingIds.length,
    l.seedsNeeded > 0 ? l.seedsNeeded : "",
    l.uncounted.length > 0 ? `${l.uncounted.length} (${Array.from(new Set(l.uncounted.map((u) => u.reason))).join("; ")})` : "",
    l.stockReview ? [l.assigned?.label,onHandText(l.onHand),l.stockReview,l.assigned?.review].filter(Boolean).join(" / ") :
    l.assigned ? [l.assigned.label,onHandText(l.onHand),l.assigned.review].filter(Boolean).join(" / ") :
      l.lotChecks?.length ? ["Exact match - " + onHandText(l.onHand), ...l.lotChecks.map(v => v.reason+" - "+v.label)].join(" / ") : onHandText(l.onHand),
    l.toOrder === null ? "compare by hand" : l.toOrder,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
