import { parseUnits } from "@/lib/utils";
import { isMeasuredPick } from "@/lib/yield-capture/measurement";

export type StockAction = "count" | "harvest" | "use" | "waste";
export type StockChange = {
  id: string;
  item_id: string;
  unit: string;
  action: StockAction;
  quantity: number;
  revision: number;
  note: string;
};
export type Movement = StockChange & {
  before_qty: number | null;
  after_qty: number;
  actor_name: string;
  created_at: string;
};
export type Crop = {
  id: string;
  name: string;
  unit_type: string | null;
  yield_unit: string | null;
  is_archived: boolean;
};
export type Balance = {
  item_id: string;
  item_name: string;
  unit: string;
  amount: number;
  updated_at: string;
  revision: number;
};
export type Reference = { item_id: string; unit: string; quantity: number };
export type ProduceData = {
  crops: Crop[];
  balances: Balance[];
  movements: Movement[];
  harvested: Reference[] | null;
  delivered: Reference[] | null;
  since: string;
  today: string;
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const unitCode = /^[a-z][a-z0-9_/-]{0,23}$/;
const validAmount = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000000 &&
  Math.round(n * 1000) / 1000 === n;

export function cropUnits(item: Crop): string[] {
  return [...new Set([...parseUnits(item.unit_type), ...parseUnits(item.yield_unit)]
    .map(s => s.toLowerCase()).filter(s => unitCode.test(s)))];
}

export function isStockChange(input: unknown): input is StockChange {
  if (!input || typeof input !== "object") return false;
  const v = input as Partial<StockChange>;
  return typeof v.id === "string" && uuid.test(v.id) &&
    typeof v.item_id === "string" && uuid.test(v.item_id) &&
    typeof v.unit === "string" && unitCode.test(v.unit) &&
    typeof v.revision === "number" && Number.isInteger(v.revision) && v.revision >= 0 && v.revision <= 2147483646 &&
    (v.action === "count" || v.action === "harvest" || v.action === "use" || v.action === "waste") &&
    validAmount(v.quantity) && (v.action === "count" || (v.quantity > 0 && v.revision > 0)) &&
    typeof v.note === "string" && v.note.length <= 160 && !/\p{Cc}/u.test(v.note) &&
    ((v.action !== "waste" && !(v.action === "count" && v.revision > 0)) || v.note.trim().length > 0);
}

export function validBalance(b: Balance): boolean {
  return validAmount(b.amount) && typeof b.unit === "string" && unitCode.test(b.unit) &&
    Number.isInteger(b.revision) && b.revision > 0 && uuid.test(b.item_id);
}

// Keep quantity input as text. Number("") is zero, which could clear a whole count.
export function parseQuantity(input: string): number | null {
  const raw = input.trim();
  if (!/^(?:\d+|\d*\.\d{1,3})$/.test(raw)) return null;
  return validAmount(Number(raw)) ? Number(raw) : null;
}

export function afterChange(before: number | null, action: StockAction, qty: number): number | null {
  if (!validAmount(qty)) return null;
  if (action === "count") return qty;
  if (!validAmount(before) || qty === 0) return null;
  const amount = (Math.round(before * 1000) + Math.round(qty * 1000) * (action === "harvest" ? 1 : -1)) / 1000;
  return validAmount(amount) ? amount : null;
}

export function sameStock(a: Pick<Reference, "item_id" | "unit">, item: string, unit: string) {
  return a.item_id === item && a.unit === unit;
}

export type HarvestRow = {
  plantings: { item_id: string | null };
  unit: string;
  quantity: number;
  source: string;
  notes?: string | null;
  field_estimate: boolean | null;
};

export function measured(rows: HarvestRow[]): Reference[] {
  return rows.flatMap(r => {
    // Old pick rows with no estimate flag can be the requested amount.
    if (!r.plantings.item_id || r.field_estimate === true ||
      (r.field_estimate !== false && r.source !== "manual" && !isMeasuredPick(r))) return [];
    return [{ item_id: r.plantings.item_id, quantity: r.quantity, unit: r.unit }];
  });
}

// Refuse partial totals on bad input. Neither source feeds the stock balance.
export function referenceTotals(rows: Reference[]): Reference[] | null {
  const result = new Map<string, Reference>();
  for (const row of rows) {
    const unit = row.unit?.trim().toLowerCase();
    if (!uuid.test(row.item_id) || !unit || !unitCode.test(unit) || !validAmount(row.quantity)) return null;
    const key = row.item_id + "/" + unit;
    const prev = result.get(key)?.quantity ?? 0;
    result.set(key, { item_id: row.item_id, unit,
      quantity: (Math.round(prev * 1000) + Math.round(row.quantity * 1000)) / 1000 });
  }
  return [...result.values()];
}

export function practice(data: ProduceData, change: StockChange, stamp: string): ProduceData {
  const matches = (row: Balance) => sameStock(row, change.item_id, change.unit);
  const current = data.balances.find(matches);
  const crop = data.crops.find(c => c.id === change.item_id);
  const before = current?.amount ?? null;
  const after = afterChange(before, change.action, change.quantity);
  if (!isStockChange(change) || after === null || (current?.revision ?? 0) !== change.revision ||
    (!current && (!crop || crop.is_archived || !cropUnits(crop).includes(change.unit))) ||
    data.movements.some(m => m.id === change.id)) return data;
  const revision = change.revision + 1;
  const balance = { item_id: change.item_id, item_name: crop?.name ?? current!.item_name,
    unit: change.unit, revision, amount: after, updated_at: stamp };
  const movement = { ...change, revision, before_qty: before, after_qty: after,
    actor_name: "Practice", created_at: stamp };
  return { ...data, balances: [balance, ...data.balances.filter(b => !matches(b))],
    movements: [movement, ...data.movements] };
}
