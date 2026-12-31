import { isAddedExtra } from "@/lib/delivery-origin";
import { isEventOnlyItem } from "@/lib/order-availability";

/** One restaurant, one date. The dashboard and receiver summary read the same quantities. */
interface Item {
  id: string;
  name: string;
  unit_type?: string | null;
  image_url?: string | null;
  is_event_item?: boolean | null;
  show_in_regular_menu?: boolean | null;
}

interface OrderItem {
  id: string;
  availability_items: { items: Item | null } | null;
  quantity_requested: number | string;
  quantity_fulfilled: number | string | null;
  is_shorted?: boolean;
  shortage_reason?: string | null;
  replacement_label?: string | null;
  replacement_quantity?: number | string | null;
  replacement_unit?: string | null;
  picked_at?: string | null;
  received_at?: string | null;
  unit_type?: string | null;
  size_label?: string | null;
  color_key?: string | null;
  variety_key?: string | null;
}

interface DeliveryItem {
  id: string;
  items: Item | null;
  quantity: number | string;
  unit?: string | null;
  size_label?: string | null;
  is_bonus?: boolean | null;
  added_as_extra?: boolean | null;
  received_at?: string | null;
}

export interface ReceivingLine {
  item: Item;
  unit: string;
  sizeLabel: string | null;
  colorKey: string | null;
  varietyKey: string | null;
  ordered: number;
  delivered: number;
  status: "ready" | "short" | "pending" | "extra";
  shortageReason: string | null;
  substitute?: string;
  // Keep the original check-off target even when several rows contribute.
  dbId: string;
  kind: "order_item" | "delivery_item";
  receivedAt: string | null;
}

const sizeKey = (size?: string | null) => (size ?? "").trim().toLowerCase();
const unitKey = (unit: string | null | undefined, item: Item) =>
  (unit?.trim() || item.unit_type || "").split(",").map((u) => u.trim().toUpperCase()).find(Boolean) || "EA";

// Both order and delivery quantities are decimal(10,2). Keep a split such as
// 0.30 - 0.20 from turning a complete 0.10 line into a shortage.
const quantity = (n: number) => Math.round(n * 100) / 100;

// Legacy logs lack sizes. Cover the biggest shortfall first, keeping any real
// over-delivery on the last line. Sort a copy to keep display order stable.
function distribute(lines: ReceivingLine[], remaining: number, known?: Map<ReceivingLine, number>) {
  const need = (line: ReceivingLine) => Math.max(0, quantity(line.ordered - line.delivered));
  const sorted = [...lines].sort((a, b) => need(b) - need(a));
  function credit(line: ReceivingLine, amount: number) {
    const give = Math.min(remaining, Math.max(0, amount));
    line.delivered = quantity(line.delivered + give);
    remaining = quantity(remaining - give);
  }
  // The delivery log combines colors/varieties of one size. Use the picked
  // amounts to allocate that total before giving any to a shorted variant.
  if (known) {
    for (const line of sorted) credit(line, (known.get(line) ?? 0) - line.delivered);
  }
  sorted.forEach((line, index) => {
    credit(line, index === sorted.length - 1 ? remaining : need(line));
  });
}

function reconcile(lines: ReceivingLine[], entries: DeliveryItem[]) {
  const regular = new Map<string, number>();
  const bonuses = new Map<string, number>();
  for (const entry of entries) {
    const size = sizeKey(entry.size_label);
    const key = lines.some((line) => sizeKey(line.sizeLabel) === size) ? size : "";
    const totals = isAddedExtra(entry) ? bonuses : regular;
    totals.set(key, quantity((totals.get(key) ?? 0) + Number(entry.quantity)));
  }

  // Fulfillment and the ordinary delivery log describe the same produce.
  // Use the log where present (even a zero), falling back per uncovered size.
  // A bonus alone must never erase the original picked/fulfilled quantity.
  const known = new Map<ReceivingLine, number>();
  for (const line of lines) {
    if (regular.has("") || regular.has(sizeKey(line.sizeLabel))) {
      known.set(line, line.delivered);
      line.delivered = 0;
    }
  }
  for (const totals of [regular, bonuses]) {
    const allocation = totals === regular ? known : undefined;
    for (const [size, qty] of totals) {
      if (size) distribute(lines.filter((line) => sizeKey(line.sizeLabel) === size), qty, allocation);
    }
    if (totals.has("")) distribute(lines, totals.get("")!, allocation);
  }
}

export function buildReceiverLines(
  orderItems: readonly OrderItem[],
  deliveryItems: readonly DeliveryItem[],
): ReceivingLine[] {
  const lines: ReceivingLine[] = [];
  const groups = new Map<string, { orders: ReceivingLine[]; entries: DeliveryItem[] }>();
  function groupFor(item: Item, unit: string) {
    const key = `${item.id}__${unit}`;
    if (!groups.has(key)) groups.set(key, { orders: [], entries: [] });
    return groups.get(key)!;
  }
  for (const row of deliveryItems) {
    if (row.items) groupFor(row.items, unitKey(row.unit, row.items)).entries.push(row);
  }
  for (const row of orderItems) {
    const item = row.availability_items?.items;
    if (!item) continue;
    const unit = unitKey(row.unit_type, item);
    const group = groupFor(item, unit);
    const ordered = Number(row.quantity_requested);
    // An extra entered before close-out can be the only logged row. Picking
    // alone records a timestamp and need not fill in quantity_fulfilled.
    const pickedWithLog = row.picked_at && !row.is_shorted &&
      group.entries.some((e) => !sizeKey(e.size_label) || sizeKey(e.size_label) === sizeKey(row.size_label));
    const line: ReceivingLine = {
      item, unit, ordered,
      delivered: Number(row.quantity_fulfilled ?? (pickedWithLog ? ordered : 0)),
      sizeLabel: row.size_label ?? null,
      colorKey: row.color_key ?? null,
      varietyKey: row.variety_key ?? null,
      status: row.is_shorted ? "short" : "pending",
      shortageReason: row.shortage_reason ?? null,
      // A substitute describes this shortage. It is not an additional charge,
      // quantity of the ordered crop, or an independent receiving check.
      ...(row.is_shorted && row.replacement_label?.trim() ? { substitute: [
        row.replacement_quantity, row.replacement_unit?.trim().toUpperCase(), row.replacement_label.trim(),
      ].filter(v=>v != null && v !== "").join(" ") } : {}),
      dbId: row.id, kind: "order_item", receivedAt: row.received_at ?? null,
    };
    group.orders.push(line);
    lines.push(line);
  }
  for (const { orders, entries } of groups.values()) {
    if (!orders.length) {
      // Each check belongs to exactly one delivery row. A prior check must
      // never transfer to additional produce, even when the crop is identical.
      for (const entry of entries) {
        const item = entry.items!;
        lines.push({
          item, unit: unitKey(entry.unit, item),
          sizeLabel: entry.size_label ?? null, colorKey: null, varietyKey: null,
          ordered: 0, delivered: quantity(Number(entry.quantity)),
          status: "extra", shortageReason: null,
          dbId: entry.id, kind: "delivery_item", receivedAt: entry.received_at ?? null,
        });
      }
      continue;
    }
    reconcile(orders, entries);
    for (const line of orders) {
      if (line.ordered > 0 && line.delivered >= line.ordered) {
        line.status = "ready";
        line.shortageReason = null;
      } else if (line.delivered > 0 || entries.length) {
        line.status = "short";
      }
    }
  }
  return lines;
}


/** Every kitchen order for the delivery day shares its physical delivery log. */
export function buildKitchenReceiving(
  allOrders: readonly { status?: string; order_items?: readonly OrderItem[] | null; freeform_notes?: string | null; event_date?: string | null }[],
  delivery: { closed_at?: string | null; status?: string; delivery_items?: readonly DeliveryItem[] | null } | null | undefined,
) {
  const orders = allOrders.filter(order=>order.status !== "draft" && order.status !== "cancelled");
  const closed = !!delivery?.closed_at || delivery?.status === "closed" || delivery?.status === "finalized";
  const orderItems = orders.flatMap((order) => order.order_items ?? []);
  const eventIds = new Set(orders.filter((order) => order.event_date).flatMap((order) => (order.order_items ?? []).map((line) => line.id)));
  const notes = orders.map((order) => order.freeform_notes?.trim()).filter(Boolean);
  // In the interactive view every explicitly added extra has its own receipt.
  // It may have been packed after the original crop was already checked.
  const entries = delivery?.delivery_items ?? [];
  const extras = entries.filter(isAddedExtra);
  const base = entries.filter(row => !isAddedExtra(row));
  const portions = orderItems.map(row => {
    if (!row.picked_at || row.quantity_fulfilled != null || row.is_shorted) return row;
    const crop = row.availability_items?.items;
    if (!crop || !extras.some(x => x.items?.id === crop.id && unitKey(x.unit, crop) === unitKey(row.unit_type, crop))) return row;
    return { ...row, quantity_fulfilled: row.quantity_requested };
  });
  const lines = [...buildReceiverLines(portions, base), ...buildReceiverLines([], extras)].map((line) => ({
    ...line,
    status: closed && line.status === "pending" ? "short" as const : line.status,
    isEvent: (line.kind === "order_item" && eventIds.has(line.dbId)) || isEventOnlyItem(line.item),
  }));
  return { lines, freeformNotes: notes.length ? notes.join("\n\n") : null };
}

/** A surplus on an ordered line is still ready; show the extra amount separately. */
export function receivingDifference(line: Pick<ReceivingLine, "ordered" | "delivered">) {
  return quantity(line.delivered - line.ordered);
}

export function receivingProgress(lines: readonly Pick<ReceivingLine, "receivedAt">[]) {
  const total = lines.length;
  const checked = lines.filter((line) => Boolean(line.receivedAt)).length;
  return { total, checked, remaining: total - checked, percent: total ? Math.round(checked / total * 100) : 0 };
}
