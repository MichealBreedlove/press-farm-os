/** The existing unique order_item_id is the identity of a pick. Keep its source
 * and link intact so undoing that check still removes just this pick. */
export const MEASURED_PICK = "Measured at harvest.";
export const ADJUSTED_MEASUREMENT = "Measured at harvest. Adjusted in calendar.";

export function isMeasuredPick(p: { source?: string | null; notes?: string | null }): boolean {
  return p.source === "pick" && (p.notes === MEASURED_PICK || p.notes === ADJUSTED_MEASUREMENT);
}

/** A check mark alone records the requested amount. Older picks without an
 * estimate flag count only with an explicit measurement marker. A manager
 * correction can have an empty note and a cleared estimate flag. */
export function isMeasuredHarvest(p: {
  source?: string | null; notes?: string | null; field_estimate?: boolean | null;
}): boolean {
  if (p.field_estimate === true) return false;
  return p.source === "manual" || (p.source === "pick" && (p.field_estimate === false || isMeasuredPick(p)));
}

export type Measurement = {
  id: string;
  version: string;
  quantity: number;
  requested: number;
  unit: string;
  pickedOn: string;
  event: boolean;
  measured: boolean;
  preview: boolean;
  plantingId: string;
  sources: { id: string; label: string; labelEs: string }[];
};

export function validAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1_000_000 &&
    Math.round(value * 1000) / 1000 === value;
}
