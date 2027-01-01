import type { OrderFormData } from "@/components/order/OrderForm";
import type { AvailabilityItemWithItem } from "@/types";
import { EVENT_MENU_KEY_PREFIX } from "@/lib/constants";
import { enumerateCells } from "./lines";
import { isEventOnlyItem, resolveUnits } from "@/lib/order-availability";

export const DRAFT_KEY = "press_farm_order";

export interface DraftScope {
  actorId: string;
  restaurantId: string;
  deliveryDate: string;
  editingOrderId?: string;
  editingOrderRevision?: string | null;
  reorderId?: string;
}

// A refresh of the same edit must keep its original revision. Switching
// accounts, kitchens, order modes or source orders starts a different form.
export function formIdentity(s: DraftScope) {
  return JSON.stringify([s.actorId, s.restaurantId, s.deliveryDate, s.editingOrderId, s.reorderId]);
}

export function readDraftText(): string | null {
  try { return sessionStorage.getItem(DRAFT_KEY); } catch { return null; }
}

const nonempty = (x: unknown): x is string => typeof x === "string" && !!x.trim();
const optionalText = (x: unknown) => x == null || typeof x === "string";

// sessionStorage can outlive sign-out on a shared kitchen tablet.
export function parseDraft(raw: string | null, actorId: string): OrderFormData | null {
  if (!raw || !actorId) return null;
  try {
    const d = JSON.parse(raw);
    if (d?.actorId !== actorId || !nonempty(d.idempotencyKey) || !nonempty(d.restaurantId)
        || !nonempty(d.restaurantName) || !nonempty(d.deliveryDateFormatted)
        || !nonempty(d.deliveryDate) || !/^\d{4}-\d{2}-\d{2}$/.test(d.deliveryDate)
        || typeof d.freeformNotes !== "string" || !Array.isArray(d.items) || !d.items.length
        || (d.editingOrderId != null && (!nonempty(d.editingOrderId) || !nonempty(d.editingOrderRevision)
          || d.addingToOrderId != null || d.reorderId != null))
        || (d.reorderId != null && !nonempty(d.reorderId))) return null;
    for (const it of d.items) {
      if (!nonempty(it?.availabilityItemId) || !nonempty(it.itemName) || !nonempty(it.unitType)
          || !Number.isFinite(it.quantity) || it.quantity <= 0
          || !["regular", "events", "press_bar"].includes(it.menuSection)
          || ![it.sizeLabel, it.colorKey, it.varietyKey, it.chefNote, it.category].every(optionalText)) return null;
    }
    return d;
  } catch { return null; }
}

type ChefLine = Pick<OrderFormData["items"][number],
  "availabilityItemId" | "itemName" | "sizeLabel" | "colorKey" | "varietyKey" | "quantity" | "chefNote"
> & { unitType: string | null; menuSection: string | null };

/** Use the same currently offered cells for server edits and saved drafts.
 * Never combine a retired unit with the remaining single-unit quantity. */
export function placeChefLines(items: ChefLine[], catalog: AvailabilityItemWithItem[]) {
  const quantities: Record<string, number> = {};
  const itemColors: Record<string, string[]> = {};
  const itemVarieties: Record<string, string[]> = {};
  const itemNotes: Record<string, string> = {};
  const eventChecked: Record<string, boolean> = {};
  const splitOpen: Record<string, boolean> = {};
  const mainRows = new Set(items.filter(it => it.menuSection !== "events").map(it => it.availabilityItemId));
  const offered = new Map(catalog.filter(ai => ai.status !== "unavailable").map(ai => [ai.id, ai]));
  const missing: string[] = [];
  // The picker has one set of options per cell and a single note per row.
  // An ambiguous edit must never be flattened into a replacement order.
  const conflicts = new Set<string>();
  const notes = new Map<string, string>();

  for (const it of items) {
    const ai = offered.get(it.availabilityItemId);
    const units = ai ? resolveUnits(ai.item, ai.available_units) : [];
    // Single-unit keys omit the unit. Check the actual unit as well to avoid
    // silently turning a saved number of bunches into pounds after a republish.
    const cell = ai && Array.from(enumerateCells(ai)).find(c =>
      (it.unitType ? (c.unit ?? units[0]) === it.unitType : units.length === 1) &&
      (c.size ?? null) === (it.sizeLabel ?? null));
    if (!ai || !cell || (it.menuSection === "events" && !ai.item.is_event_item)
        || (it.menuSection === "regular" && isEventOnlyItem(ai.item))
        || (it.menuSection === "press_bar" && !ai.item.is_press_bar_item)) {
      missing.push(it.itemName);
      continue;
    }
    const event = it.menuSection === "events";
    const split = event && mainRows.has(ai.id);
    const prefix = split ? EVENT_MENU_KEY_PREFIX : "";
    if (split) splitOpen[ai.id] = true;
    else if (event) eventChecked[ai.id] = true;
    const key = prefix + cell.key;
    const row = prefix + ai.id;
    const note = it.chefNote ?? "";
    if (key in quantities || (notes.has(row) && notes.get(row) !== note)) {
      conflicts.add(it.itemName);
      continue;
    }
    notes.set(row, note);
    quantities[key] = it.quantity;
    if (it.colorKey) itemColors[key] = it.colorKey.split(",").filter(Boolean);
    if (it.varietyKey) itemVarieties[key] = it.varietyKey.split(",").filter(Boolean);
    if (it.chefNote) itemNotes[prefix + ai.id] = it.chefNote;
  }
  return { missing, conflicts: [...conflicts], quantities, itemColors, itemVarieties, itemNotes, eventChecked, splitOpen };
}

export function restoreChefDraft(saved: OrderFormData | null, scope: DraftScope, catalog: AvailabilityItemWithItem[]) {
  if (!saved || formIdentity(saved) !== formIdentity(scope)) return null;
  if (scope.editingOrderId && (!scope.editingOrderRevision || scope.editingOrderRevision !== saved.editingOrderRevision)) {
    return { warning: "This order changed while you were reviewing it. The latest kitchen order is shown. Check it before re-entering your changes." } as const;
  }

  const { missing, conflicts, ...mapped } = placeChefLines(saved.items, catalog);
  if (conflicts.length) return {
    warning: "The draft contains separate choices for " + conflicts.join(", ") + ". Check the saved order before making changes.",
  } as const;
  // Never restore a partial list into a replacement edit.
  if (missing.length && scope.editingOrderId) {
    return { warning: "The menu changed for " + missing.join(", ") + ". Your draft was set aside. Check the kitchen order before editing." } as const;
  }
  return {
    warning: missing.length ? "No longer offered in the selected unit or size. Check these items before submitting — " + missing.join(", ") : null,
    initial: {
      ...mapped,
      freeformNotes: saved.freeformNotes, token: saved.idempotencyKey,
    },
  };
}

export function clearConfirmedDraft(submitted: string, formattedDate: string) {
  // Storage can become unavailable after the server has already accepted
  // the order. A cleanup error must never prompt a second submission.
  try { if (readDraftText() === submitted) sessionStorage.removeItem(DRAFT_KEY); } catch { /* Best effort. */ }
  try { sessionStorage.setItem("press_farm_order_confirmed_date", formattedDate); } catch { /* Best effort. */ }
}
