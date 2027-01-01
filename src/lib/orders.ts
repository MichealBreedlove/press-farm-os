/**
 * Order-line merge planning.
 *
 * When a chef re-submits against an existing order ("merge mode"), incoming
 * lines that match an existing line on (availability item + unit + size +
 * color + menu section) have their quantities summed; unmatched lines are
 * appended. This is the pure decision core — the route applies the returned
 * plan via DB writes. Kept here (route files can't export helpers) so the
 * matching + summing can be unit-tested.
 */

export interface MergeableLine {
  availability_item_id: string;
  unit_type?: string | null;
  size_label?: string | null;
  color_key?: string | null;
  variety_key?: string | null;
  menu_section?: string | null;
  quantity_requested: number;
  unit_price_at_order?: number | null;
  /** Chef's per-line note. Not part of the merge identity. */
  notes?: string | null;
}

export interface ExistingOrderLine extends MergeableLine {
  id: string;
}

/**
 * The identity of an order line for merge purposes. Two lines merge iff every
 * discriminator matches (a null/absent value is normalized to ""), so SM and
 * LG of the same item — or the same item on the Events vs Regular menu — stay
 * distinct lines rather than collapsing together.
 */
export function orderLineKey(l: MergeableLine): string {
  return [
    l.availability_item_id,
    l.unit_type ?? "",
    l.size_label ?? "",
    l.color_key ?? "",
    l.variety_key ?? "",
    l.menu_section ?? "",
  ].join("|");
}

/** An update to an existing line. `notes: null` = leave the stored note. */
export interface MergeUpdate {
  id: string;
  quantity_requested: number;
  notes: string | null;
}

/**
 * Combine a line's stored note with a follow-up submission's note. Returns
 * null when there's nothing new to write (the RPC keeps the stored note).
 */
export function mergeLineNotes(prior?: string | null, next?: string | null): string | null {
  const p = (prior ?? "").trim();
  const n = (next ?? "").trim();
  if (!n || n === p) return null;
  return p ? `${p} / ${n}` : n;
}

/**
 * Plan a merge of incoming lines against the order's existing lines.
 *
 * - Matched incoming line → an update summing its quantity onto the existing
 *   line's quantity.
 * - Unmatched incoming line → inserted as-is.
 *
 * Quantities are coerced with Number() to match the route's defensive parsing.
 */
export function planOrderItemMerge<T extends MergeableLine>(
  existing: ExistingOrderLine[],
  incoming: T[],
): { toInsert: T[]; toUpdate: MergeUpdate[] } {
  const key = (line: MergeableLine) => JSON.stringify([orderLineKey(line), line.unit_price_at_order ?? null]);
  const existingByKey = new Map(existing.map(line => [key(line), line]));
  const additions = new Map<string, T>();
  const updates = new Map<string, MergeUpdate>();
  for (const line of incoming) {
    const identity = key(line);
    const match = existingByKey.get(identity);
    if (match) {
      const current = updates.get(match.id);
      updates.set(match.id, {
        id: match.id,
        quantity_requested: Number(current?.quantity_requested ?? match.quantity_requested) + Number(line.quantity_requested),
        notes: mergeLineNotes(current?.notes ?? match.notes, line.notes) ?? current?.notes ?? null,
      });
    } else {
      const added = additions.get(identity);
      if (!added) additions.set(identity, { ...line });
      else {
        added.quantity_requested = Number(added.quantity_requested) + Number(line.quantity_requested);
        added.notes = mergeLineNotes(added.notes, line.notes) ?? added.notes;
      }
    }
  }
  return { toInsert: [...additions.values()], toUpdate: [...updates.values()] };
}

/**
 * Stale availability-id recovery for order submission.
 *
 * A chef's cart can carry availability ids that no longer match the delivery
 * date being submitted: the form was rendered from a prior date's rows
 * (rollover before materialization), the admin republished the date, or a
 * tab sat open across a cycle. The ITEM the chef picked is still knowable —
 * every availability row names its item_id — so rather than bouncing the
 * whole order, map each stale id to the current date's row for the same
 * item, and only refuse the lines whose item is genuinely gone or turned
 * unavailable.
 *
 * `staleRows` are the rows behind the ids that failed validation (any date,
 * same restaurant — RLS already scopes the chef's read). `currentRows` are
 * this restaurant's rows for the delivery date being submitted, all
 * statuses.
 */
export interface StaleAvailabilityRow {
  id: string;
  item_id: string;
}

export interface CurrentAvailabilityRow {
  id: string;
  item_id: string;
  status: string;
  item?: { name?: string | null } | null;
}

export interface StaleIdResolution {
  /** stale id → current-date id, for ids whose item is orderable today */
  remap: Map<string, string>;
  /** Names of items that exist for the date but are marked unavailable */
  unavailableNames: string[];
  /** Ids that could not be resolved at all (unknown row, or item has no row for the date) */
  unresolved: string[];
}

export function resolveStaleAvailabilityIds(
  staleIds: string[],
  staleRows: StaleAvailabilityRow[],
  currentRows: CurrentAvailabilityRow[],
): StaleIdResolution {
  const itemByStaleId = new Map(staleRows.map((r) => [r.id, r.item_id]));
  const currentByItem = new Map(currentRows.map((r) => [r.item_id, r]));

  const remap = new Map<string, string>();
  const unavailableNames: string[] = [];
  const unresolved: string[] = [];

  for (const staleId of staleIds) {
    const itemId = itemByStaleId.get(staleId);
    const current = itemId ? currentByItem.get(itemId) : undefined;
    if (!current) {
      unresolved.push(staleId);
      continue;
    }
    if (current.status === "unavailable") {
      const name = current.item?.name;
      if (name) unavailableNames.push(name);
      else unresolved.push(staleId);
      continue;
    }
    remap.set(staleId, current.id);
  }

  return { remap, unavailableNames, unresolved };
}
