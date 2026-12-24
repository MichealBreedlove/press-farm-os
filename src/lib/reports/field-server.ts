import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import type { CostSetting } from "@/lib/operations/costs";
import { readStock } from "@/lib/operations/inventory";
import { previewOnly } from "@/lib/operations/preview";
import { fieldMoney, kitchens, losses, margins, production, shortages, storageWaste,
  type Crop, type Cut, type PostedDelivery, type StorageLoss, type Expense, type Loss, type Ordered, type Period, type Pick, type Portion,
  type Rows, type Shift } from "./field";
import { activity, changes, stockPrefix, type Change, type Entry, type OrderAction, type Person, type Signed,
  type StockRecord, type Task } from "./field-activity";

type Db = ReturnType<typeof createAdminClient>;
type Query = { order: (field: string) => { range: (lo: number, hi: number) =>
  PromiseLike<{ data: unknown[] | null; error: unknown }> } };

// A failed second page invalidates that source. Other sections stay usable.
export async function reportRows<T>(query: Query): Promise<Rows<T>> {
  try {
    const result = await fetchAllRows<unknown>((lo, hi) => query.order("id").range(lo, hi));
    return result.error ? null : result.data as T[];
  } catch {
    return null;
  }
}

// The caller requires an active admin and verifies this is a single farm.
// Some relations, including field_activity, are missing from generated client types.
export async function loadField(db: Db, farmId: string, period: Period) {
  const admin = db as any;
  const { start, end, from, until } = period;
  const posted = ["logged", "finalized", "closed"];
  const own = (table: string, fields: string) => admin.from(table).select(fields).eq("farm_id", farmId);
  const tray = "microgreen_batches!inner(microgreen_crops!inner(name,variety,farm_id))";
  const practice = previewOnly();
  const [deliveries, expenses, labor, picks, cuts, lines, orders, lost, settings, waste] = await Promise.all([
    reportRows<PostedDelivery>(admin.from("deliveries").select("id,total_value,delivery_date,restaurant_id,restaurants!inner(farm_id,name)")
      .eq("restaurants.farm_id",farmId).in("status", posted).gte("delivery_date", start).lte("delivery_date", end)),
    reportRows<Expense>(own("farm_expenses","id,amount,category").gte("date", start).lte("date", end)),
    reportRows<Shift>(own("labor_entries","id,hours,hourly_rate").gte("date", start).lte("date", end)),
    reportRows<Pick>(own("planting_harvests","id,quantity,unit,source,notes,plantings(crop_name,variety)")
      .gte("harvested_on",start).lte("harvested_on",end)),
    reportRows<Cut>(admin.from("microgreen_harvests").select("id,yield_oz,unit,microgreen_trays!inner(" + tray + ")")
      .eq("microgreen_trays.microgreen_batches.microgreen_crops.farm_id",farmId)
      .gte("harvested_at", from).lt("harvested_at", until)),
    reportRows<Portion>(admin.from("delivery_items")
      .select("id,quantity,unit,size_label,is_bonus,item_id,line_total,items(id,name,category),deliveries!inner(delivery_date,status,restaurants!inner(farm_id))")
      .eq("deliveries.restaurants.farm_id",farmId).in("deliveries.status",posted)
      .gte("deliveries.delivery_date",start).lte("deliveries.delivery_date",end)),
    reportRows<Ordered>(admin.from("order_items")
      .select("id,is_shorted,shortage_reason,quantity_requested,quantity_fulfilled,unit_type,size_label,color_key,variety_key,menu_section,replacement_label,replacement_quantity,replacement_unit,replacement_item_id,orders!inner(delivery_date,event_date,status,restaurants!inner(name,farm_id)),availability_items(items(name,category,unit_type))")
      .eq("orders.restaurants.farm_id",farmId).in("orders.status",["submitted","in_progress","fulfilled"])
      .gte("orders.delivery_date",start).lte("orders.delivery_date",end)),
    reportRows<Loss>(admin.from("microgreen_trays").select("id,lost_reason," + tray)
      .eq("microgreen_batches.microgreen_crops.farm_id",farmId).eq("status","lost")
      .gte("terminated_at", from).lt("terminated_at", until)),
    period.rolling ? null : reportRows<CostSetting>(own("farm_settings","id,key,value,updated_at")
      .like("key", "ops\\_cost\\_" + period.key + "\\_%")),
    practice ? null : reportRows<StorageLoss>(own("produce_movements","id,item_id,quantity,unit,produce_balances!inner(item_name)")
      .eq("action","waste").gte("created_at",from).lt("created_at",until)),
  ]);
  return {
    money: fieldMoney(deliveries, expenses, labor), production: production(picks, cuts, lines),
    shortages: shortages(orders), losses: losses(lost), margins: margins(end, lines, settings),
    kitchens: kitchens(deliveries), waste: storageWaste(waste), practice,
    shiftCount: labor?.length ?? null, expenses: expenses?.length ?? null,
  };
}

// Fetch current labels only for records on the visible page. Removed records
// still have their history even when no label can be looked up.
type Kitchen = { restaurants?: { name: string }; delivery_date?: string };
type Reference = Kitchen & {
  id: string; title?: string; orders?: Kitchen; deliveries?: Kitchen; items?: Crop;
  availability_items?: { items?: Crop }; plantings?: { crop_name: string };
};
async function changeLabels(db: Db, log: Change[]) {
  const admin = db as any;
  const labels = new Map<string,string>();
  const columns = [
    ["orders", "delivery_date,restaurants(name)"],
    ["order_items", "orders(delivery_date,restaurants(name)),availability_items(items(name))"],
    ["deliveries", "delivery_date,restaurants(name)"],
    ["delivery_items", "deliveries(delivery_date,restaurants(name)),items(name)"],
    ["farm_tasks", "title"],
    ["planting_harvests", "plantings(crop_name)"],
    ["farm_settings", "key,value"],
  ];
  await Promise.all(columns.map(async ([table, fields]) => {
    const ids = [...new Set(log.filter(row => row.entity === table).map(row => row.record_key))];
    if (!ids.length) return;
    if (table === "farm_settings") {
      const keys = ids.filter(k => k.startsWith(stockPrefix) && /^[a-f\d-]{36}$/i.test(k.slice(stockPrefix.length)));
      if (!keys.length) return;
      const records = await reportRows<StockRecord>(admin.from(table).select("id," + fields).in("key", keys));
      for (const row of records ?? []) {
        try {
          const stock = readStock(row.key.slice(stockPrefix.length), row.value);
          labels.set(table + "/" + row.key, stock.name);
        } catch { /* Preserve the log even if this label is missing. */ }
      }
      return;
    }
    const rows = await reportRows<Reference>(admin.from(table).select("id," + fields).in("id", ids));
    for (const row of rows ?? []) {
      const place = row.orders ?? row.deliveries ?? row;
      const name = [place.restaurants?.name, place.delivery_date, row.items?.name, row.title,
        row.plantings?.crop_name, row.availability_items?.items?.name].filter(Boolean).join(" · ");
      if (name) labels.set(table + "/" + row.id, name);
    }
  }));
  return labels;
}

export const activityPageSize = 40;
export async function loadActivity(db: Db, farmId: string, period: Period, page: number, detailed: boolean) {
  const admin = db as any;
  const { from, until } = period;
  const offset = (page - 1) * activityPageSize;
  const people = reportRows<Person>(admin.from("profiles").select("id,full_name"));
  if (detailed) {
    const profiles = await people;
    try {
      const result = await admin.from("field_activity")
        .select("id,occurred_at,actor_id,entity,record_key,action,changes")
        .gte("occurred_at", from).lt("occurred_at", until)
        .order("occurred_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + activityPageSize);
      if (result.error || !result.data) throw new Error("Missing change log");
      const log: Change[] = result.data;
      const visible = log.slice(0, activityPageSize);
      return { rows: changes(visible, profiles, await changeLabels(db, visible)), next: log.length > activityPageSize,
        missing: profiles ? [] : ["profiles"], invalid: 0 };
    } catch {
      return { rows: null, next: false, missing: [], invalid: 0 };
    }
  }
  const [profiles, orders, deliveries, entries, tasks, supplies] = await Promise.all([
    people,
    reportRows<OrderAction>(admin.from("order_audit")
      .select("id,actor_name,actor_id,created_at,action,delivery_date,restaurants!inner(name,farm_id)")
      .eq("restaurants.farm_id", farmId).gte("created_at", from).lt("created_at", until)),
    reportRows<Signed>(admin.from("deliveries").select("id,closed_at,closed_by_name,delivery_date,restaurants!inner(name,farm_id)")
      .eq("restaurants.farm_id", farmId).gte("closed_at", from).lt("closed_at", until)),
    reportRows<Entry>(admin.from("planting_harvests").select("id,created_at,created_by,harvested_on,plantings(crop_name)")
      .eq("farm_id",farmId).gte("created_at", from).lt("created_at", until)),
    reportRows<Task>(admin.from("farm_tasks").select("id,completed_at,completed_by,title").eq("farm_id",farmId)
      .gte("completed_at", from).lt("completed_at", until)),
    reportRows<StockRecord>(admin.from("farm_settings").select("id,key,value").eq("farm_id",farmId)
      .like("key","ops\\_stock\\_v1\\_%")),
  ]);
  const timeline = activity(period, { profiles, orders, deliveries, entries, tasks, supplies });
  return { ...timeline, rows: timeline.rows.slice(offset, offset + activityPageSize),
    next: timeline.rows.length > offset + activityPageSize };
}
