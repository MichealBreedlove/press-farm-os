import { readStock, stockActions, stockSites } from "@/lib/operations/inventory";
import { formatDateTimePacific } from "@/lib/utils";
import type { Period, Rows } from "./field";

export type Person = { id: string; full_name: string | null };
export type OrderAction = {
  created_at: string; actor_name: string | null; actor_id: string | null;
  action: string; delivery_date: string | null; restaurants: { name: string };
};
export type Signed = { closed_at: string; closed_by_name: string | null; delivery_date: string; restaurants: { name: string } };
export type Task = { completed_at: string; completed_by: string | null; title: string };
export type Entry = { created_at: string; created_by: string | null; harvested_on: string; plantings: { crop_name: string } | null };
export type StockRecord = { key: string; value: string | null };
export type Change = {
  occurred_at: string; actor_id: string | null; entity: string; record_key: string;
  action: string; changes: Record<string, { before: unknown; after: unknown }> | null;
};
export type Activity = { at: string; actor: string | null; group: string; title: string; details: string[] };

function people(rows: Rows<Person>) {
  const names = new Map((rows ?? []).map(p => [p.id, p.full_name?.trim()]));
  return (id: string | null) => id && names.get(id) || null;
}

export const stockPrefix = "ops_stock_v1_";
export function activity(period: Period, data: {
  profiles: Rows<Person>; orders: Rows<OrderAction>; deliveries: Rows<Signed>;
  entries: Rows<Entry>; tasks: Rows<Task>; supplies: Rows<StockRecord>;
}) {
  const who = people(data.profiles);
  const missing = Object.entries(data).filter(([, rows]) => rows == null).map(([key]) => key);
  const rows: Activity[] = [];
  for (const row of data.orders ?? []) rows.push({
    at: row.created_at, actor: row.actor_name?.trim() || who(row.actor_id), group: "Orders",
    title: [row.restaurants?.name, row.action.replaceAll("_"," "), row.delivery_date].filter(Boolean).join(" · "), details: [],
  });
  for (const row of data.deliveries ?? []) rows.push({
    at: row.closed_at, actor: row.closed_by_name?.trim() || null, group: "Receiving",
    title: [row.restaurants?.name, "Signed for delivery", row.delivery_date].filter(Boolean).join(" · "), details: [],
  });
  for (const row of data.entries ?? []) rows.push({
    at: row.created_at, actor: who(row.created_by), group: "Harvest",
    title: ["Created harvest entry", row.plantings?.crop_name, row.harvested_on].filter(Boolean).join(" · "), details: [],
  });
  for (const row of data.tasks ?? []) rows.push({
    at: row.completed_at, actor: who(row.completed_by), group: "Work",
    title: "Completed · " + row.title, details: [],
  });
  let invalid = 0;
  for (const setting of data.supplies ?? []) {
    if (!setting.key.startsWith(stockPrefix)) continue;
    try {
      const stock = readStock(setting.key.slice(stockPrefix.length), setting.value);
      for (const entry of stock.history) rows.push({
        at: entry.at, actor: entry.actor.trim() || null, group: "Stock",
        title: [stockActions[entry.action], stock.name, stockSites[entry.site]].join(" · "),
        details: [entry.previous + " → " + entry.after + " " + stock.unit],
      });
    } catch {
      invalid++;
    }
  }
  const start = Date.parse(period.from), end = Date.parse(period.until);
  const inPeriod = rows.filter(row => Date.parse(row.at) >= start && Date.parse(row.at) < end);
  return { missing, invalid, rows: inPeriod.sort((a,b) => Date.parse(b.at) - Date.parse(a.at)) };
}

// Allow only human-readable operational fields. Never render raw JSON, notes,
// setting payloads, account identifiers or arbitrary future database columns.
const fields = new Map([
  ["quantity_requested", "Requested"], ["quantity_fulfilled", "Fulfilled"], ["quantity", "Quantity"],
  ["replacement_quantity", "Replacement"], ["unit", "Unit"], ["unit_type", "Unit"],
  ["status", "Status"], ["is_shorted", "Shortage"], ["is_bonus", "Extra"], ["delivery_date", "Delivery date"],
  ["due_date", "Due"], ["picked_at", "Harvested"], ["packed_at", "Packed"], ["dropped_at", "Delivered"],
  ["received_at", "Received"], ["closed_at", "Signed"], ["completed_at", "Completed"],
  ["pick_credit", "Already harvested"], ["location_place", "Location"],
]);
const entities = new Map([
  ["orders", "Order"], ["order_items", "Order line"], ["farm_tasks", "Task"], ["farm_settings", "Stock"],
  ["planting_harvests", "Harvest"], ["delivery_items", "Delivery line"], ["deliveries", "Delivery"],
  ["microgreen_trays", "Tray"], ["microgreen_harvests", "Tray harvest"],
]);
const actions = new Map([["insert","created"], ["update","updated"], ["delete","deleted"]]);

function display(key: string, value: unknown) {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  if (typeof value !== "string" || value.length > 48) return "recorded";
  if (key.endsWith("_at") && Number.isFinite(Date.parse(value))) return formatDateTimePacific(value);
  return value.replaceAll("_"," ");
}

export function changes(log: Rows<Change>, profiles: Rows<Person>, labels = new Map<string, string>()): Activity[] | null {
  const who = people(profiles);
  return log && log.map(row => {
    const details: string[] = [];
    for (const [key, label] of fields) {
      const change = row.changes?.[key];
      if (!change || typeof change !== "object") continue;
      details.push(label + " · " + display(key, change.before) + " → " + display(key, change.after));
    }
    const assignees = row.changes?.assignee_ids ?? row.changes?.assigned_to;
    if (assignees) {
      const list = (v: unknown) => (Array.isArray(v) ? v : [v]).filter(Boolean)
        .map(id => who(id) || "Unknown account").join(", ") || "Unassigned";
      details.push("Assigned · " + list(assignees.before) + " → " + list(assignees.after));
    }
    const current = labels.get(row.entity + "/" + row.record_key);
    const record = current || (/^[a-f\d-]{36}$/i.test(row.record_key) ? row.record_key.slice(0,8) : "");
    return {
      at: row.occurred_at, actor: who(row.actor_id), group: "Change history", details,
      title: (entities.get(row.entity) || "Record") + " " + (actions.get(row.action.toLowerCase()) || "changed") +
        (record ? " · " + record : ""),
    };
  }).sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
}
