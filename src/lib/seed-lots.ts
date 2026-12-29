/** Match case and spacing consistently when grouping and reserving lots. */
export const seedLabelKey = (s: string | null | undefined) =>
  (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

type LotStock = { status: string; is_low: boolean | null; on_hand: number | null };

export function activeSeedLot(lot: Pick<LotStock, "status">) {
  return lot.status === "active" || lot.status === "low";
}

export function lowSeedLot(lot: LotStock) {
  return activeSeedLot(lot) &&
    (lot.status === "low" || !!lot.is_low || (lot.on_hand != null && lot.on_hand <= 0));
}
