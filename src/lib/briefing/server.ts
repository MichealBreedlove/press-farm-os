import type { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { loadCrewRecords } from "@/lib/operations/crew-server";
import { loadPlanning } from "@/lib/planning/server";
import { balances } from "@/lib/planning/plan";
import { readiness } from "@/lib/planning/readiness";
import { LOOKBACK, amount, crewDesk, deliveryDesk, prioritized,
  type Alert, type BriefingData, type Order, type Drop, type Shortage } from "./alerts";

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
  const data = await loadPlanning(today,"openWeek");
  const alerts: Alert[] = [];
  for (const row of balances(data, 0)) {
    if (!row.bookings.length) continue;
    const { deadline } = readiness(data, row);
    if (!deadline || deadline.gap === 0) continue;
    const { gap, required, day, kitchens } = deadline;
    const names = kitchens.map(k => data.kitchens[k] || k).join(", ");
    const booked = amount(required) + " " + row.unit + " needed through this date.";
    alerts.push({ id: "risk/" + row.id, day, area: "Harvest", title: row.item.name + " · " + names,
      label: gap == null ? "Count in field" : "Possible shortage",
      detail: booked + (gap == null ? " Supply unknown." : " Estimated gap of " + amount(gap) + " " + row.unit + ". Check stock before cutting."),
      check: gap != null, action: "Review demand", href: "/admin/planning" });
  }
  return { alerts, skipped: data.skipped };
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
  if (risk?.skipped) warnings.push("Some order lines lack the details needed for a supply estimate. Check Orders.");
  return { today, warnings, days: kitchen?.days ?? null, orders: kitchen?.orders ?? null,
    alerts: prioritized([...(kitchen?.alerts ?? []), ...(field ?? []), ...(risk?.alerts ?? [])], today) };
}
