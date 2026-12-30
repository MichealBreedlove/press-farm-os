import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { addDays, daysBetween } from "@/lib/forecasting/dates";
import type { ForecastMicrogreenBatchRow } from "@/lib/forecasting/types";
import { DEFAULT_FIELD_LAYOUT, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { remainingPicks, toRequests, type Handoff, type Ordered } from "./requests";
import { harvests, WEEKS, type Catalog, type Micro, type Picked, type Tray } from "./supply";
import { successionData, type DatedField } from "./succession";
import { predictions, type PlanningData } from "./plan";
import { summarizeValue, type Expense, type ValueDelivery, type ValueLine } from "./finance";

type SowingItem = Catalog & { recurring_sow_active?:boolean; recurring_sow_interval_days?:number|null; recurring_sow_anchor_date?:string|null };
type SowWindow = {item_id:string|null;starts_on:string;due_date:string};
type Restaurant = { id: string; slug: string; name: string };
type Query = { order: (column: string) => { range: (lo: number, hi: number) =>
  PromiseLike<{ data: unknown[] | null; error: unknown }> } };

async function all<T>(query: Query) {
  const result = await fetchAllRows<unknown>((lo, hi) => query.order("id").range(lo, hi));
  if (result.error) throw new Error("Incomplete planning data");
  return result.data as T[];
}

// Called only after the page's active admin check. The current installation has
// one farm and no profile-to-farm relation. Never aggregate across installations.
export async function loadPlanning(today: string, scope: "planning" | "openWeek" | "outlook" = "planning"): Promise<PlanningData> {
  // Generated types predate several growing and multi-chef columns.
  const db = createAdminClient() as any;
  const farm = await db.from("farms").select("id").single();
  if (farm.error || !farm.data?.id) throw new Error("Cannot identify a single farm");
  const own = (table: string, cols: string) => db.from(table).select(cols).eq("farm_id", farm.data.id);
  const since = addDays(today, -56);
  const openWeek = scope === "openWeek";
  const needsProgress = openWeek || scope === "outlook";
  const last = addDays(today, openWeek ? 6 : WEEKS * 7 - 1);
  const valuePromise = scope !== "planning" ? null : Promise.all([
    all<ValueDelivery>(db.from("deliveries").select("id,delivery_date,status,total_value")
      .gte("delivery_date", since).lt("delivery_date", today)),
    all<ValueLine>(db.from("delivery_items")
      .select("id,delivery_id,item_id,line_total,quantity,unit,is_bonus,deliveries!inner(delivery_date)")
      .gte("deliveries.delivery_date", since).lt("deliveries.delivery_date", today)),
    all<Expense>(own("farm_expenses", "id,date,amount,category").gte("date", since).lt("date", today)),
  ]).then(([deliveries, lines, expenses]) => summarizeValue(today, deliveries, lines, expenses)).catch(() => null);

  const [restaurants, catalog, ordered, accepted, fields, picks, crops, batches, trays, cut, packed, layout, value, handoffs, sowJobs] =
    await Promise.all([
      all<Restaurant>(own("restaurants", "id,slug,name")),
      all<SowingItem>(own("items", "id,name,category,unit_type,seasonal_months,days_to_maturity,days_to_maturity_baby,sow_method,indoor_start_weeks,harvest_window_days,yield_per_row_ft,yield_unit,is_archived,recurring_sow_active,recurring_sow_interval_days,recurring_sow_anchor_date")),
      all<Ordered>(db.from("order_items")
        .select((needsProgress ? "picked_at,packed_at,received_at,pick_credit," : "") +
          "id,quantity_requested,quantity_fulfilled,is_shorted,unit_type,size_label,color_key,variety_key,menu_section,availability_items(item_id),orders!inner(delivery_date,status,restaurant_id,event_date)")
        .in("orders.status", openWeek ? ["submitted"] : ["submitted", "in_progress", "fulfilled"])
        .gte("orders.delivery_date", openWeek ? today : addDays(today, -406)).lte("orders.delivery_date", last)),
      openWeek ? [] : all<{ order_item_id: string }>(db.from("event_requests").select("id,order_item_id")
        .eq("status", "accepted").not("order_item_id", "is", null)),
      all<DatedField>(own("plantings", "id,crop_name,item_id,variety,status,sow_date,transplant_date,harvest_start,harvest_end,termination_date,bed_feet,quantity,quantity_unit,location_place,location_quadrant,location_rows,harvest_size")
        .or("status.is.null,status.neq.cancelled")),
      all<Picked>(own("planting_harvests", "id,planting_id,quantity,unit,source,notes,harvested_on,field_estimate").lte("harvested_on", today)),
      all<Micro>(own("microgreen_crops", "id,item_id,name,variety,is_active,ideal_harvest_day,harvest_min_days,harvest_max_days,is_continuous_harvest,productive_life_days,yield_per_tray")),
      all<ForecastMicrogreenBatchRow>(db.from("microgreen_batches")
        .select("id,crop_id,sow_date,planned_blackout_end,planned_harvest_date,tray_count").lte("sow_date", last)),
      all<Tray>(db.from("microgreen_trays").select("id,batch_id,status,terminated_at").is("terminated_at", null)),
      all<{ tray_id: string }>(db.from("microgreen_harvests").select("id,tray_id")),
      all<{ source_tray_id: string }>(db.from("delivery_items").select("id,source_tray_id").not("source_tray_id", "is", null)),
      db.from("farm_settings").select("value").eq("key", "field_layout").maybeSingle(),
      valuePromise,
      needsProgress ? all<Handoff>(db.from("deliveries").select("id,restaurant_id,delivery_date,status,closed_at,restaurants!inner(farm_id)")
        .eq("restaurants.farm_id", farm.data.id).gte("delivery_date", today).lte("delivery_date", addDays(today,6))) : [],
      openWeek ? [] : all<SowWindow>(own("farm_tasks","id,item_id,starts_on,due_date")
        .eq("type","sow").in("status",["open","snoozed","completed"]).gte("due_date",today).lte("starts_on",last))
        .catch(()=>null),
    ]);
  if (layout.error) throw new Error("Cannot verify row lengths");
  const { lines, skipped } = toRequests(openWeek ? remainingPicks(ordered, handoffs) : ordered, restaurants, catalog, accepted);
  const skippedUpcoming = skipped && !openWeek
    ? toRequests(ordered.filter(o=>o.orders.delivery_date>=today),restaurants,catalog,accepted).skipped : skipped;
  const used = new Set([...cut.map(t => t.tray_id), ...packed.map(t => t.source_tray_id)]);
  const parsedLayout = parseFieldLayout(layout.data?.value);
  const rowLengths = parsedLayout === DEFAULT_FIELD_LAYOUT ? { quadrants: {} } : parsedLayout;
  const windows = harvests(today, catalog, fields, rowLengths, picks, crops, batches, trays, used);
  const prediction = predictions(lines, today);
  const needed = new Set([...prediction.forecast.map(d => d.itemId), ...windows.map(w => w.itemId),
    ...(value?.crops.map(c => c.itemId) ?? [])]);
  if (scope === "outlook") {
    for (const p of fields) if (p.item_id && p.status==="terminated") needed.add(p.item_id);
    for (const item of catalog) if (item.yield_unit && Number(item.yield_per_row_ft)>0) needed.add(item.id);
  }
  const kitchens = Object.fromEntries(restaurants.map(r => [r.slug, r.name]));
  const openBookings = scope === "outlook" ? toRequests(remainingPicks(ordered,handoffs),restaurants,catalog,accepted)
    .lines.filter(line=>line.day >= today && line.day <= addDays(today,6)) : undefined;
  // Mirror the approval guard, including recurring dates beyond the task generator's horizon.
  const sowingWindows = sowJobs?.flatMap(t=>t.item_id ? [{itemId:t.item_id,from:t.starts_on,to:t.due_date}] : []) ?? null;
  if (sowingWindows && !openWeek) {
    for (const p of fields) if (p.item_id && p.sow_date && p.sow_date>=today && p.sow_date<=last && p.status!=="terminated")
      sowingWindows.push({itemId:p.item_id,from:p.sow_date,to:p.sow_date});
    for (const item of catalog) {
      const step=item.recurring_sow_interval_days, anchor=item.recurring_sow_anchor_date;
      if (!needed.has(item.id) || !item.recurring_sow_active || !step || step<=0) continue;
      if (!anchor) { sowingWindows.push({itemId:item.id,from:today,to:last}); continue; }
      const offset=daysBetween(anchor,today);
      for (let n=0;n<WEEKS*7;n++) {
        const distance=offset+n;
        if (distance>0 && distance%step===0) {
          const from=addDays(today,n);
          sowingWindows.push({itemId:item.id,from,to:from});
        }
      }
    }
  }
  return { today, kitchens, openBookings, skippedUpcoming, sowingWindows, items: catalog.filter(i => needed.has(i.id)), crops: crops.filter(c => c.item_id && needed.has(c.item_id)),
    windows, ...prediction, skipped, value, succession: openWeek ? undefined : successionData(today,rowLengths,fields,picks,needed) };
}
