import type { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { loadCrewRecords } from "@/lib/operations/crew-server";
import { loadPlanning } from "@/lib/planning/server";
import { loadWeather } from "@/lib/operations/weather-server";
import { harvestDesk } from "./harvest";
import { LOOKBACK, crewDesk, deliveryDesk, prioritized,
  type BriefingData, type Order, type Drop, type Shortage } from "./alerts";

type Client = ReturnType<typeof createAdminClient>;

async function kitchenRecords(client: Client, farmId: string, today: string) {
  const first = addDaysISO(today, -LOOKBACK), end = addDaysISO(today, 6);
  const db = client as any; // Supabase types predate close-out and replacements.
  const ticket = "id,delivery_date,restaurant_id,status,restaurants!inner(name,farm_id)";
  const [orders, drops, short] = await Promise.all([
    fetchAllRows<Order>((lo,hi) => db.from("orders").select(ticket)
      .eq("restaurants.farm_id",farmId).in("status",["submitted","in_progress","fulfilled"])
      .gte("delivery_date",first).lte("delivery_date",end).order("id").range(lo,hi)),
    fetchAllRows<Drop>((lo,hi) => db.from("deliveries").select(ticket + ",closed_at")
      .eq("restaurants.farm_id",farmId).gte("delivery_date",first).lte("delivery_date",end)
      .order("id").range(lo,hi)),
    fetchAllRows<Shortage>((lo,hi) => db.from("order_items")
      .select("id,order_id,quantity_requested,quantity_fulfilled,unit_type,replacement_label,availability_items(items(name,unit_type)),orders!inner(delivery_date,restaurants!inner(farm_id))")
      .eq("is_shorted",true).eq("orders.restaurants.farm_id",farmId)
      .gte("orders.delivery_date",first).lte("orders.delivery_date",end).order("id").range(lo,hi)),
  ]);
  if (orders.error || drops.error || short.error) throw new Error("Incomplete delivery records");
  return deliveryDesk(today, orders.data, drops.data, short.data);
}

async function harvestRisks(today: string) {
  const [data, weather] = await Promise.all([
    loadPlanning(today, "openWeek"), loadWeather(today).catch(() => []),
  ]);
  return harvestDesk({ ...data, weather });
}

// Each panel fails independently. Never substitute zero for an unavailable source.
export async function loadBriefing(db: Client, farmId: string, today: string): Promise<BriefingData> {
  const [kitchen, field, risk] = await Promise.all([
    kitchenRecords(db, farmId, today).catch(() => null),
    loadCrewRecords(db, farmId, today).then(crewDesk).catch(() => null),
    harvestRisks(today).catch(() => null),
  ]);
  const warnings: string[] = [];
  if (!kitchen) warnings.push("Orders, recorded shortages and delivery status could not load.");
  if (!field) warnings.push("Crew and planting deadlines could not load.");
  if (!risk) warnings.push("Harvest estimates could not load.");
  if (risk?.incompleteWeather) warnings.push("Some outdoor forecasts are unavailable. Check harvest conditions in person.");
  if (risk?.skipped) warnings.push("Some order lines lack the details needed for a supply estimate. Check Orders.");
  return { today, warnings, days: kitchen?.days ?? null, orders: kitchen?.orders ?? null,
    alerts: prioritized([...(kitchen?.alerts ?? []), ...(field ?? []), ...(risk?.alerts ?? [])], today) };
}
