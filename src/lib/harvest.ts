import type { ItemCategory, UnitType } from "@/types";
import { CATEGORY_ORDER } from "@/lib/constants";

export interface HarvestGridRow {
  itemId: string;
  name: string;
  unit: UnitType;
  /** Size the chef picked ("Baby", "Large", "Quarter"…); null if the item has no sizes.
   *  Different sizes of the same leaf are picked separately, so they are separate rows. */
  sizeLabel?: string | null;
  /** Specific color the chef requested (e.g. "Red, Yellow"); null if none. */
  colorKey?: string | null;
  /** Specific variety the chef requested (e.g. "Genovese, Thai"); null if none. */
  varietyKey?: string | null;
  /** restaurantId → qty (for the restaurants that placed orders this date) */
  qtyByRestaurant: Record<string, number>;
  total: number;
  /** order_item ids contributing to this row (when the source rows carry ids). */
  lineIds: string[];
  /** Contributing lines already resolved — picked_at set OR shorted. */
  resolvedLineCount: number;
  /** Exact line state, so shortages and completed deliveries are never toggled accidentally. */
  lineStates?: { qty?: number; credit?: number; version?: string | null; id: string; restaurantId?: string; picked: boolean; shorted: boolean; editable: boolean }[];
}

/** Stable identity for a grid row — item × container × size × color × variety. */
export function harvestRowKey(row: Pick<HarvestGridRow, "itemId" | "unit" | "sizeLabel" | "colorKey" | "varietyKey">): string {
  return `${row.itemId}|${row.unit}|${row.sizeLabel ?? ""}|${row.colorKey ?? ""}|${row.varietyKey ?? ""}`;
}

/** No remaining pick action. A closed or received line is never a synthetic pick. */
export function isRowResolved(row: Pick<HarvestGridRow, "lineIds" | "resolvedLineCount" | "lineStates">): boolean {
  if (row.lineStates?.length && row.lineStates.length === row.lineIds.length) {
    return row.lineStates.every(line => line.picked || line.shorted || !line.editable);
  }
  return row.lineIds.length > 0 && row.resolvedLineCount >= row.lineIds.length;
}

export function harvestEditableIds(row: HarvestGridRow): string[] {
  return row.lineStates ? row.lineStates.filter(line => line.editable && !line.shorted).map(line => line.id) : row.lineIds;
}

export function isRowHarvested(row: HarvestGridRow): boolean {
  if (!row.lineStates) return isRowResolved(row);
  const open = row.lineStates.filter(line => line.editable && !line.shorted);
  const pickable = open.length ? open : row.lineStates.filter(line => !line.shorted);
  return pickable.length > 0 && pickable.every(line => line.picked);
}

/** A kitchen portion is independently checkable; other kitchens are untouched. */
export function harvestRestaurantPortion(row: HarvestGridRow, restaurantId: string): HarvestGridRow | null {
  const lineStates = row.lineStates?.filter(line => line.restaurantId === restaurantId);
  if (!lineStates?.length) return null;
  return { ...row, lineStates, lineIds: lineStates.map(line => line.id),
    resolvedLineCount: lineStates.filter(line => line.picked || line.shorted).length };
}

/** Apply successful line-level updates without hiding unrelated portions or shortages. */
export function overlayHarvestPicks(row: HarvestGridRow, overrides: Record<string, boolean>): HarvestGridRow {
  if (!row.lineStates) return row;
  const lineStates = row.lineStates.map(line => ({ ...line, picked: overrides[line.id] ?? line.picked }));
  return { ...row, lineStates, resolvedLineCount: lineStates.filter(line => line.picked || line.shorted).length };
}

/** Only show a remainder for comparable, open portions. A recorded shortage
 * changes the portion to the fulfilled quantity and never creates a new pick. */
export function harvestRemainder(row: HarvestGridRow) {
  let picked = 0, remaining = 0;
  for (const line of row.lineStates ?? []) {
    if (line.shorted || !line.qty) continue;
    const done = line.picked ? line.qty : Math.min(line.qty, Math.max(0,line.credit ?? 0));
    picked += done;
    if (line.editable) remaining += line.qty - done;
  }
  return { picked: +picked.toFixed(4), remaining: +remaining.toFixed(4) };
}

/** Search only the displayed crop/variant/location; never alter the order allocations. */
export function harvestMatchesSearch(row: HarvestGridRow, query: string, extra: string[] = []): boolean {
  const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  const haystack = fold([row.name, row.sizeLabel, row.varietyKey, row.colorKey, row.unit, ...extra].filter(Boolean).join(" "));
  return words.every(word => haystack.includes(word));
}

/** Mark only open, non-shorted lines, while preserving actual shortages. */
export function applyHarvestPick(row: HarvestGridRow, picked: boolean): HarvestGridRow {
  if (!row.lineStates) return { ...row, resolvedLineCount: picked ? row.lineIds.length : 0 };
  const lineStates = row.lineStates.map(line => line.editable && !line.shorted ? { ...line, picked } : line);
  return { ...row, lineStates, resolvedLineCount: lineStates.filter(line => line.picked || line.shorted).length };
}

export interface HarvestGridCategory {
  key: ItemCategory;
  rows: HarvestGridRow[];
}

export interface HarvestGridContainer {
  unit: string;
  label: string;
  count: number;
  icon: string;
}

/**
 * Minimal order shape the harvest roll-up needs — a subset of the
 * orders + order_items + availability_item → item join used by both
 * /admin/orders/[date] and /harvest.
 */
export interface HarvestOrderItem {
  /** order_item id — optional; when present rows collect it into lineIds. */
  id?: string | null;
  quantity_requested: number | null;
  quantity_fulfilled: number | null;
  is_shorted: boolean | null;
  replacement_label?: string | null;
  replacement_quantity?: number | null;
  replacement_unit?: string | null;
  unit_type: string | null;
  size_label?: string | null;
  color_key?: string | null;
  variety_key?: string | null;
  picked_at?: string | null;
  received_at?: string | null;
  packed_at?: string | null;
  pick_credit?: number | null;
  field_version?: string | null;
  availability_item?: {
    item?: {
      id: string;
      name: string;
      category?: string | null;
      unit_type?: string | null;
    } | null;
  } | null;
}

export interface HarvestOrder {
  locked?: boolean;
  status: string;
  restaurant?: { id: string; name: string } | null;
  order_items?: HarvestOrderItem[] | null;
}

/** Substitutions describe a shortage. They never become picks or extras.
 * Send only the recorded crop details to the crew, without chef notes or prices. */
export function crewSubstitutions(orders: readonly (HarvestOrder & { delivery_date: string })[], date: string) {
  return orders.flatMap(order => {
    const kitchen = order.restaurant?.name.trim();
    if (!kitchen || order.delivery_date !== date || order.status === "draft" || order.status === "cancelled") return [];
    return (order.order_items ?? []).flatMap(line => {
      const label = line.replacement_label?.trim();
      if (!line.id || !line.is_shorted || !label) return [];
      const crop = [line.availability_item?.item?.name, line.size_label, line.variety_key, line.color_key]
        .map(value => value?.trim()).filter(Boolean).join(" · ");
      const amount = line.replacement_quantity;
      return [{
        id: line.id, kitchen, crop,
        requested: line.quantity_requested, filled: line.quantity_fulfilled,
        unit: line.unit_type?.trim().toUpperCase() || "",
        replacement: label,
        amount: amount ?? null,
        replacementUnit: amount == null ? "" : line.replacement_unit?.trim().toUpperCase() || "",
      }];
    });
  });
}

export type CrewSubstitution = ReturnType<typeof crewSubstitutions>[number];

export interface HarvestAggregate {
  /** Restaurants that placed an order, in harvester-friendly column order. */
  restaurantsInPlay: { id: string; name: string }[];
  /** Rows grouped by category (CATEGORY_ORDER), alphabetical within each. */
  categories: HarvestGridCategory[];
  /** Container tallies by unit, largest first. */
  containers: HarvestGridContainer[];
  /** Distinct (item, container, color, variety) rows. */
  itemCount: number;
  /** Every order line across all orders on the date. */
  totalLines: number;
  /** Lines resolved = picked OR shorted. */
  resolvedLines: number;
  /** Orders still in 'submitted' status. */
  submittedOrderCount: number;
}

/** Vessel label + icon per unit code — English display defaults. */
export const CONTAINER_MAP: Record<string, { label: string; icon: string }> = {
  lg: { label: "Large To-Go", icon: "📦" },
  sm: { label: "Small To-Go", icon: "📦" },
  lbs: { label: "Green Bin", icon: "🟩" },
  bx: { label: "Box", icon: "📦" },
  bu: { label: "Bunch", icon: "🌿" },
  qt: { label: "Quart", icon: "🥤" },
  pt: { label: "Pint", icon: "🥤" },
  cs: { label: "Case", icon: "📦" },
  kit: { label: "Kit", icon: "🧰" },
};

/**
 * Stable harvester-friendly restaurant ordering
 * (Press → Understudy → Press Bar → Events → others).
 */
export function harvestRestaurantOrder(name: string): number {
  const lower = name.toLowerCase();
  if (lower === "press") return 0;
  if (lower.includes("under")) return 1;
  if (lower.includes("bar")) return 2;
  if (lower.includes("event")) return 3;
  return 100;
}

/**
 * Roll up every order_item across every restaurant into (item, container,
 * size, color, variety) buckets — the combined cross-restaurant pick list for a
 * delivery date. Pure function extracted from /admin/orders/[date] so the
 * harvester portal (/harvest) renders the exact same list.
 *
 * Different containers/sizes/varieties/colors of the same crop stay on
 * separate rows (you pick each one separately — a Baby leaf and a Large leaf
 * are different picks); regular + events lines of the same (crop, container,
 * size, variety, color) sum together.
 */
export function aggregateHarvest(orders: HarvestOrder[]): HarvestAggregate {
  orders = orders.filter((order) => order.status !== "cancelled" && order.status !== "draft");
  const restaurantsInPlay: { id: string; name: string }[] = [];
  const seenRestaurantIds = new Set<string>();
  for (const o of orders) {
    const r = o.restaurant;
    if (!r?.id || seenRestaurantIds.has(r.id)) continue;
    seenRestaurantIds.add(r.id);
    restaurantsInPlay.push({ id: r.id, name: r.name });
  }
  restaurantsInPlay.sort((a, b) => {
    const oa = harvestRestaurantOrder(a.name);
    const ob = harvestRestaurantOrder(b.name);
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name);
  });

  type AggRow = HarvestGridRow & { category: ItemCategory };
  const itemMap = new Map<string, AggRow>();
  let totalLines = 0;
  let resolvedLines = 0;
  let submittedOrderCount = 0;
  for (const order of orders) {
    if (order.status === "submitted") submittedOrderCount += 1;
    const restaurantId = order.restaurant?.id;
    for (const oi of order.order_items ?? []) {
      const item = oi.availability_item?.item;
      if (!item) continue;
      totalLines += 1;
      // A line is "resolved" if admin either checked it off as picked OR
      // marked it shorted — both close the loop for receiver hand-off.
      if (oi.picked_at || oi.is_shorted) resolvedLines += 1;

      const lineUnit = ((oi.unit_type ?? "").trim().toLowerCase() ||
        (String(item.unit_type ?? "").split(",").map((u: string) => u.trim()).filter(Boolean)[0] ?? "ea")) as UnitType;
      const qty = oi.is_shorted ? Number(oi.quantity_fulfilled ?? 0) : Number(oi.quantity_requested ?? 0);
      if (qty <= 0 || !restaurantId) continue;

      const sizeLabel = (oi.size_label ?? "").trim();
      const colorKey = (oi.color_key ?? "").trim();
      const varietyKey = (oi.variety_key ?? "").trim();

      const key = `${item.id}|${lineUnit}|${sizeLabel}|${colorKey}|${varietyKey}`;
      let row = itemMap.get(key);
      if (!row) {
        row = {
          itemId: item.id,
          name: item.name,
          category: (item.category ?? "other") as ItemCategory,
          unit: lineUnit,
          sizeLabel: sizeLabel || null,
          colorKey: colorKey || null,
          varietyKey: varietyKey || null,
          qtyByRestaurant: {},
          total: 0,
          lineIds: [],
          resolvedLineCount: 0,
          lineStates: [],
        };
        itemMap.set(key, row);
      }
      row.qtyByRestaurant[restaurantId] = (row.qtyByRestaurant[restaurantId] ?? 0) + qty;
      row.total += qty;
      if (oi.id) {
        row.lineIds.push(oi.id);
        row.lineStates!.push({
          id: oi.id, restaurantId, picked: Boolean(oi.picked_at), shorted: Boolean(oi.is_shorted),
          qty, version: oi.field_version ?? null, credit: Number(oi.pick_credit ?? 0),
          editable: !order.locked && !oi.packed_at && !oi.received_at &&
            (order.status === "submitted" || order.status === "in_progress"),
        });
        if (oi.picked_at || oi.is_shorted) row.resolvedLineCount += 1;
      }
    }
  }

  const harvestByCategory: Record<string, HarvestGridRow[]> = {};
  for (const row of itemMap.values()) {
    if (!harvestByCategory[row.category]) harvestByCategory[row.category] = [];
    harvestByCategory[row.category].push(row);
  }
  for (const cat of Object.keys(harvestByCategory)) {
    harvestByCategory[cat].sort((a, b) => a.name.localeCompare(b.name));
  }
  const categories: HarvestGridCategory[] = CATEGORY_ORDER
    .filter((c) => harvestByCategory[c])
    .map((c) => ({ key: c, rows: harvestByCategory[c] }));

  const containerCounts: Record<string, HarvestGridContainer> = {};
  for (const row of itemMap.values()) {
    if (row.unit === "ea") continue;
    const c = CONTAINER_MAP[row.unit];
    if (!c) continue;
    if (!containerCounts[row.unit]) {
      containerCounts[row.unit] = { unit: row.unit, label: c.label, count: 0, icon: c.icon };
    }
    containerCounts[row.unit].count += row.total;
  }
  const containers = Object.values(containerCounts)
    .filter((v) => v.count > 0)
    .sort((a, b) => b.count - a.count);

  return {
    restaurantsInPlay,
    categories,
    containers,
    itemCount: itemMap.size,
    totalLines,
    resolvedLines,
    submittedOrderCount,
  };
}
