/**
 * Planting calendar — rotation (build 21). For each piece of ground: what
 * has grown there, in order, with its plant family, and a note where a crop
 * follows another of the same family. The family comes from the catalog
 * item (`items.plant_family`, build 4); a planting with no catalog item, or
 * a crop with no family on record, is shown without one and is never
 * flagged — an unknown family is not a clash.
 * Pure; tested in tests/lib/planting-rotation.test.ts.
 */

import { diffDays, fieldSpan, laneKeysFor, plantingLabel } from "./compute";
import { plantFamilyLabel } from "./growing";
import type { DateSpan, LaneGroup, PlantingRow } from "./types";

/** A crop that follows its own family within this many days counts as following it. */
export const ROTATION_DAYS = 730;

export interface GroundCrop {
  plantingId: string;
  label: string;
  /** The family key, or null when it is not on record. */
  family: string | null;
  /** The days it is in the ground. */
  span: DateSpan;
  status: string | null;
}

export interface FamilyRepeat {
  /** The crop that was there first. */
  earlierId: string;
  /** The crop that follows it. */
  laterId: string;
  family: string;
  /** Days of bare ground between them. */
  gapDays: number;
}

export interface GroundRotation {
  laneKey: string;
  /** "Quadrant 1 · Row 4", "Quadrant 3 · Corn Field". */
  label: string;
  /** What has been there, in the order it went in. */
  crops: GroundCrop[];
  repeats: FamilyRepeat[];
}

/** "other" is a bucket, not a family: two "other" crops are not a clash. */
function clashFamily(family: string | null): string | null {
  return family && family !== "other" ? family : null;
}

/**
 * The crop a planting follows in the same ground: the one that came out most
 * recently before it went in. Crops that share the ground on the same days
 * (successions in one row) are side by side, not one after the other.
 */
function previousCrop(crops: GroundCrop[], later: GroundCrop): GroundCrop | null {
  let best: GroundCrop | null = null;
  for (const c of crops) {
    if (c.plantingId === later.plantingId || c.span.end >= later.span.start) continue;
    if (!best || c.span.end > best.span.end) best = c;
  }
  return best;
}

function repeatsIn(crops: GroundCrop[]): FamilyRepeat[] {
  const out: FamilyRepeat[] = [];
  for (const later of crops) {
    const family = clashFamily(later.family);
    if (!family) continue;
    const earlier = previousCrop(crops, later);
    if (!earlier || clashFamily(earlier.family) !== family) continue;
    const gapDays = diffDays(earlier.span.end, later.span.start) - 1;
    if (gapDays <= ROTATION_DAYS) out.push({ earlierId: earlier.plantingId, laterId: later.plantingId, family, gapDays });
  }
  return out;
}

/**
 * Every piece of field ground with something on record — numbered rows and
 * named ground inside a quadrant — and its crops in order. The greenhouse,
 * the planters and unplaced plantings are left out: rotation is about soil.
 * `families` maps a catalog item to its family key.
 */
export function groundRotations(plantings: PlantingRow[], groups: LaneGroup[], families: Map<string, string | null>): GroundRotation[] {
  const byId = new Map(plantings.map((p) => [p.id, p]));
  const out: GroundRotation[] = [];
  for (const group of groups) {
    if (!/^q\d+$/.test(group.key) && group.key !== "other") continue;
    for (const lane of group.lanes) {
      // "On the farm" with no spot named is not one piece of ground.
      if (lane.key === "area:") continue;
      const crops = lane.plantingIds
        .flatMap((id): GroundCrop[] => {
          const p = byId.get(id);
          const span = p ? fieldSpan(p) : null;
          if (!p || !span || p.status === "cancelled") return [];
          return [{ plantingId: p.id, label: plantingLabel(p), family: p.item_id ? (families.get(p.item_id) ?? null) : null, span, status: p.status }];
        })
        .sort((a, b) => a.span.start.localeCompare(b.span.start) || a.label.localeCompare(b.label));
      if (crops.length === 0) continue;
      out.push({
        laneKey: lane.key,
        label: group.key === "other" ? lane.label : `${group.label} · ${lane.label}`,
        crops,
        repeats: repeatsIn(crops),
      });
    }
  }
  return out;
}

export interface RotationWarning {
  /** "Quadrant 1 · Row 4". */
  where: string;
  /** The crop it would follow. */
  after: string;
  family: string;
  familyLabel: string;
  /** The day that crop comes out. */
  until: string;
}

/**
 * For a planting being placed: the ground it is going into where the last
 * crop out was the same family. `family` is the new crop's; `span` the days
 * it would be in the ground; `laneKeys` the ground chosen on the form.
 */
export function rotationWarnings(
  draft: { id: string | null; family: string | null; span: DateSpan | null; laneKeys: string[] },
  rotations: GroundRotation[],
): RotationWarning[] {
  const family = clashFamily(draft.family);
  if (!family || !draft.span) return [];
  const out: RotationWarning[] = [];
  for (const key of draft.laneKeys) {
    const ground = rotations.find((r) => r.laneKey === key);
    if (!ground) continue;
    const self: GroundCrop = { plantingId: draft.id ?? "draft", label: "", family, span: draft.span, status: null };
    const earlier = previousCrop(ground.crops.filter((c) => c.plantingId !== draft.id), self);
    if (!earlier || clashFamily(earlier.family) !== family) continue;
    if (diffDays(earlier.span.end, draft.span.start) - 1 > ROTATION_DAYS) continue;
    out.push({ where: ground.label, after: earlier.label, family, familyLabel: plantFamilyLabel(family) ?? family, until: earlier.span.end });
  }
  return out;
}

/** The ground a planting on the form would sit in, as lane keys (same rule as the Rows view). */
export function draftLaneKeys(p: PlantingRow): string[] {
  return laneKeysFor(p).filter((key) => /^q\d+:/.test(key) || (key.startsWith("area:") && key !== "area:"));
}
