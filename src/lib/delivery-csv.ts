import * as XLSX from "xlsx";
import { validDeliveryAmount } from "@/lib/delivery-amount";

export const DELIVERY_COLUMNS = [
  "Date", "Restaurant", "Item", "Quantity", "Unit", "Unit Price", "Line Total", "Status", "Notes",
  "Size", "Bonus", "Bonus Note", "Restaurant ID", "Item ID", "Delivery ID", "Line ID",
  "Line Count", "Updated At", "Source Tray ID", "Closed At",
];

const UNIT_MAP: Record<string, string> = {
  ea: "ea", each: "ea",
  sm: "sm", small: "sm",
  lg: "lg", large: "lg",
  gb: "gb", "green bin": "gb",
  lbs: "lbs", lb: "lbs", pound: "lbs", pounds: "lbs",
  bu: "bu", bunch: "bu", bunches: "bu",
  qt: "qt", quart: "qt",
  bx: "bx", box: "bx",
  cs: "cs", case: "cs",
  pt: "pt", pint: "pt",
  kit: "kit",
};

type Named = { id: string; name: string };
type RawRow = Record<string, unknown>;

function asDate(raw: string): string | null {
  let iso = raw;
  if (/^\d{1,5}(\.\d+)?$/.test(raw)) {
    const d = XLSX.SSF.parse_date_code(Number(raw));
    if (!d?.y) return null;
    iso = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  const american = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(iso);
  if (american) {
    const [, m, d, y] = american;
    iso = `${y.length === 2 ? "20" + y : y}-${m.padStart(2,"0")}-${d.padStart(2,"0")}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(iso + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === iso ? iso : null;
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function match(list: Named[], name: string, id: string, crop: boolean) {
  const exact = list.filter(x => x.name.trim().toLowerCase() === name.toLowerCase());
  const matches = exact.length || !crop || !normalize(name)
    ? exact : list.filter(x => normalize(x.name) === normalize(name));
  if (id) return matches.find(x => x.id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

function amount(raw: string, allowZero: boolean) {
  const value = raw.replace(/^\$\s*/, "");
  const digits = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(value) ? value.replaceAll(",","") : value;
  return validDeliveryAmount(digits, allowZero) ? Number(digits) : NaN;
}

type CsvLine = {
  id: string | null;
  item_id: string;
  quantity: number;
  unit: string;
  unit_price: number;
  size_label: string | null;
  is_bonus: boolean;
  bonus_note: string | null;
  source_tray_id: string | null;
};
type CsvLog = {
  id: string | null;
  delivery_date: string;
  restaurant_id: string;
  restaurant: string;
  status: string;
  notes: string | null;
  updated_at: string | null;
  count: number | null;
  lines: CsvLine[];
};

export function parseDeliveryRows(rows: RawRow[], restaurants: Named[], items: Named[], legacy: boolean) {
  const groups = new Map<string, CsvLog>();
  const lineIds = new Set<string>();
  const deliveryIds = new Set<string>();
  for (const [idx,row] of rows.entries()) {
    if (Object.values(row).every(v => !String(v ?? "").trim())) continue;
    const fields = new Map(Object.entries(row).map(([k,v]) => [normalize(k), String(v ?? "")]));
    const pick = (...keys: string[]) => {
      for (const key of keys) {
        const v = fields.get(normalize(key))?.trim();
        if (v) return v;
      }
      return "";
    };
    const problem = (reason: string) => new Error(`Row ${idx+2} · ${reason}. The file was not imported.`);
    const day = asDate(pick("Date","Delivery Date"));
    if (!day) throw problem("Enter a valid date in YYYY-MM-DD or M/D/YYYY format");
    const kitchen = match(restaurants, pick("Restaurant","Account"), pick("Restaurant ID"), false);
    if (!kitchen) throw problem("Use the full name of one existing restaurant");
    const item = match(items, pick("Item","Item Name"), pick("Item ID"), true);
    if (!item) throw problem("Crop is missing, unknown or ambiguous. Check its name and ID");
    const unit = pick("Unit").toLowerCase();
    if (!Object.hasOwn(UNIT_MAP,unit)) throw problem("Choose a recognized unit");
    const quantity = amount(pick("Quantity","Qty"),false);
    const price = amount(pick("Unit Price","Price","Price Per Unit"),true);
    if (!Number.isFinite(quantity) || !Number.isFinite(price)) throw problem("Check quantity and unit price");
    const total = pick("Line Total","Total");
    const cents = Math.round(Math.round(quantity * 100) * Math.round(price * 100) / 100);
    if (cents > 9999999999 || (total && Math.round(amount(total,true) * 100) !== cents)) {
      throw problem("Check the line total or leave it blank to recalculate");
    }
    const bonus = pick("Bonus","is_bonus").toLowerCase();
    if (!["","true","false","yes","no","1","0"].includes(bonus)) throw problem("Use Yes or No in Bonus");
    const status = pick("Status").toLowerCase() || (legacy ? "finalized" : "logged");
    if (!["pending","logged","finalized"].includes(status)) throw problem("Check the delivery status");
    const id = pick("Delivery ID") || null;
    const lineId = pick("Line ID") || null;
    const updatedAt = pick("Updated At") || null;
    const count = pick("Line Count") ? Number(pick("Line Count")) : null;
    const notes = fields.get("notes") || null;
    const source = pick("Source Tray ID") || null;
    if (pick("Closed At")) throw problem("Signed deliveries are read-only");
    if (id || lineId || updatedAt || count !== null || source) {
      if (!id || !lineId || !updatedAt || !count || !Number.isInteger(count) || !bonus ||
          !pick("Restaurant ID") || !pick("Item ID") || !["size","bonusnote","sourcetrayid"].every(k=>fields.has(k))) {
        throw problem("Use a complete delivery export, including identifiers and line counts");
      }
      if (lineIds.has(lineId)) throw problem("Duplicate line ID");
      lineIds.add(lineId);
    }

    const key = day + "/" + kitchen.id;
    let g = groups.get(key);
    if (!g) {
      if (id && deliveryIds.has(id)) throw problem("Delivery ID appears on more than one date or restaurant");
      if (id) deliveryIds.add(id);
      g = { id, delivery_date: day, restaurant_id: kitchen.id, restaurant: kitchen.name,
        updated_at: updatedAt, notes, status, count, lines: [] };
      groups.set(key,g);
    } else if (g.id !== id || g.count !== count || g.updated_at !== updatedAt ||
        g.notes !== notes || g.status !== status) {
      throw problem("All rows for this restaurant and date need the same delivery information");
    }
    g.lines.push({
      id: lineId, item_id: item.id, quantity, unit: UNIT_MAP[unit], unit_price: price,
      size_label: fields.get("size") || null, is_bonus: ["true","yes","1"].includes(bonus),
      bonus_note: fields.get("bonusnote") || null, source_tray_id: source,
    });
  }
  if (!groups.size) throw new Error("No delivery lines found.");
  for (const g of groups.values()) {
    if (g.count !== null && g.count !== g.lines.length)
      throw new Error(`Incomplete delivery for ${g.restaurant} on ${g.delivery_date}. Include all ${g.count} lines.`);
  }
  return [...groups.values()];
}

function field(value: unknown) {
  const s = String(value ?? "");
  return /[",\n\r]/.test(s) ? '"' + s.replaceAll('"','""') + '"' : s;
}

/** Reconcile every exported group against the stored header, including
 * zero-valued bonuses. Reject duplicates or any concurrent version change. */
export function deliveryCsv(rows: any[]) {
  const seen = new Set<string>();
  const totals = new Map<string, { count: number; cents: number; version: string }>();
  for (const row of rows) {
    const d = row.delivery;
    if (!d?.id || !d.restaurants?.name || !row.items?.name || !row.id || seen.has(row.id))
      throw new Error("Missing or duplicate delivery line");
    seen.add(row.id);
    const t = totals.get(d.id) ?? { count: 0, cents: 0, version: d.updated_at };
    if (t.version !== d.updated_at) throw new Error("Delivery changed during export");
    t.count++;
    t.cents += Math.round(Number(row.line_total) * 100);
    totals.set(d.id, t);
  }
  const output = [DELIVERY_COLUMNS.join(",")];
  for (const row of rows) {
    const d = row.delivery;
    const total = totals.get(d.id)!;
    if (d.total_value == null || total.cents !== Math.round(Number(d.total_value) * 100))
      throw new Error("Delivery totals disagree");
    output.push([
      d.delivery_date, d.restaurants.name, row.items.name, row.quantity, row.unit.toUpperCase(),
      Number(row.unit_price).toFixed(2), Number(row.line_total).toFixed(2), d.status, d.notes,
      row.size_label, row.is_bonus ? "Yes" : "No", row.bonus_note, d.restaurant_id, row.item_id,
      d.id, row.id, total.count, d.updated_at, row.source_tray_id, d.closed_at,
    ].map(field).join(","));
  }
  return "\uFEFF" + output.join("\r\n");
}
