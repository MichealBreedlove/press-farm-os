/**
 * Catalog review (2026-12-07): active items that have never been delivered,
 * each with the reasons it may still be in use, so Micheal can tick what to
 * archive. Pure — the page loads the signals, this decides what is shown.
 * Archiving hides an item from the catalog and the order forms; nothing is
 * deleted and it can be un-archived from the catalog list.
 */
export interface ReviewItem {
  id: string;
  name: string;
  category: string;
  parent_item_id: string | null;
  recurring_sow_active: boolean | null;
}

export interface ReviewSignals {
  /** Items with at least one delivery line. */
  delivered: Set<string>;
  /** Item → last delivery date it was ordered for. */
  lastOrdered: Map<string, string>;
  /** Items chefs can order now (available or limited on today's date or later). */
  offered: Set<string>;
  /** Items with a planting on the calendar that is not cancelled. */
  planted: Set<string>;
  /** Items tied to an active microgreen crop. */
  microgreen: Set<string>;
}

export type ReviewReason = "offered" | "ordered" | "planted" | "sowing" | "microgreen" | "parent";

export interface ReviewRow {
  id: string;
  name: string;
  category: string;
  /** Why it may still be in use; empty = no use found anywhere. */
  reasons: { key: ReviewReason; text: string }[];
}

const shortDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function catalogReview(items: ReviewItem[], s: ReviewSignals): ReviewRow[] {
  const parents = new Set(items.flatMap((i) => (i.parent_item_id ? [i.parent_item_id] : [])));
  return items
    .filter((i) => !s.delivered.has(i.id))
    .map((i) => {
      const reasons: ReviewRow["reasons"] = [];
      if (s.offered.has(i.id)) reasons.push({ key: "offered", text: "On the order form now" });
      const last = s.lastOrdered.get(i.id);
      if (last) reasons.push({ key: "ordered", text: `Ordered, last for ${shortDate(last)}` });
      if (s.planted.has(i.id)) reasons.push({ key: "planted", text: "On the Planting Calendar" });
      if (i.recurring_sow_active) reasons.push({ key: "sowing", text: "Has a recurring sowing" });
      if (s.microgreen.has(i.id) || i.category === "micros_leaves") {
        reasons.push({ key: "microgreen", text: "Microgreen — picked by the chefs, never delivered" });
      }
      if (parents.has(i.id)) reasons.push({ key: "parent", text: "Other items are grouped under it" });
      return { id: i.id, name: i.name, category: i.category, reasons };
    })
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** The rows with no use found anywhere — what "Tick the unused ones" selects. */
export const unusedIds = (rows: ReviewRow[]) => rows.filter((r) => r.reasons.length === 0).map((r) => r.id);
