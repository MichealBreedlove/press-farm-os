import { extraDestinations } from "@/lib/field/handoffs";
import { isAddedExtra } from "@/lib/delivery-origin";
import { sheetRevision } from "@/lib/field/revision";
import { previewOnly } from "@/lib/operations/preview";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { aggregateHarvest, crewSubstitutions, type HarvestOrder } from "@/lib/harvest";
import { todayPacific } from "@/lib/utils";
import { harvestTab } from "@/lib/harvest-days";
import { loadHarvestDays } from "@/lib/harvest-days-server";
import { HarvestClient, type HarvestExtra } from "./HarvestClient";
import { loadTaskBoard } from "@/lib/tasks/board";
import { loadPickSources } from "@/lib/planting-calendar/server";

export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ date?: string; tab?: string }>;
}

/**
 * /harvest — Farm Hand portal (the `harvester` role).
 *
 * The single screen a farm-hand account sees, in two tabs:
 *   - Harvest: the combined cross-restaurant pick list for a delivery date
 *     (same roll-up as the top of /admin/orders/[date], via
 *     src/lib/harvest.ts) plus the ability to add extra items to a delivery.
 *   - Tasks: every open farm task (due now / coming up / recently finished)
 *     with its photos; a farm hand can mark a task finished or undo that.
 * Bilingual English/Spanish — the language toggle lives in the client
 * component and persists per device.
 *
 * Deliberately excludes prices, chef notes, order status, and every other
 * admin surface — the crew sees what to pick and what needs doing, nothing
 * more. Tasks are created and edited on /admin/tasks.
 */
export default async function HarvestPage({ searchParams }: Props) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await (supabase as any)
    .from("profiles").select("role, is_active, full_name, must_change_password").eq("id", user.id).single();
  if (!profile || !profile.is_active) redirect("/login");
  if (profile.must_change_password) redirect("/set-password");
  // Harvesters (active) live here; admins can peek. Everyone else goes home.
  if (profile.role !== "admin" && !(profile.role === "harvester" && profile.is_active)) {
    redirect("/");
  }

  const { date: dateParam, tab: tabParam } = await searchParams;
  const today = todayPacific();

  const admin = createAdminClient();
  const preview = previewOnly();

  const { date: selected, dates, orderDates, datesUnavailable, invalidDate } =
    await loadHarvestDays(admin, today, dateParam);

  // Orders for the selected date — just the fields the harvest roll-up needs
  // (no prices, no chef notes). Admin client: cross-restaurant by design.
  const [
    { data: ordersRaw, error: orderError },
    { data: deliveriesRaw, error: extrasError },
    { data: catalogRaw, error: catalogError },
    board,
  ] = await Promise.all([
    (admin as any)
      .from("orders")
      .select(`
        id, delivery_date, status, updated_at,
        restaurant:restaurants(id, name),
        order_items(
          id, updated_at, received_at, field_version, pick_credit, packed_at,
          quantity_requested, quantity_fulfilled, is_shorted, unit_type, size_label, color_key, variety_key, picked_at,
          replacement_label, replacement_quantity, replacement_unit,
          availability_item:availability_items(
            item:items(id, name, category, unit_type)
          )
        )
      `)
      .eq("delivery_date", selected),
    // Bonus lines already logged for the date — the harvester's own "extras"
    // ledger, shown so they can see (and undo) what they've added.
    (admin as any)
      .from("deliveries")
      .select(`
        id, restaurant_id, status, closed_at,
        delivery_items ( id, received_at, field_version, packed_at, dropped_at, quantity, unit, is_bonus, items ( id, name ) )
      `)
      .eq("delivery_date", selected),
    // Catalog for the add-extra picker — names + units only, NO prices
    // (the extras API resolves pricing server-side).
    (admin as any)
      .from("items")
      .select("id, name, unit_type")
      .eq("is_archived", false)
      .order("name"),
    // Farm tasks for the Tasks tab (due now / next 14 days / done last 7).
    // Microgreen tasks are Micheal's alone — a farm hand never sees them
    // (an admin peeking at this page still does).
    loadTaskBoard(admin, today, {
      upcomingDays: 14,
      doneDays: 7,
      hideMicrogreens: profile.role !== "admin",
      // One step at a time for multi-step tasks.
      currentStageOnly: true,
    }),
  ]);

  // Keep Tasks and date navigation available through a failed sheet read.
  // Never let a read failure or invalid link look like an empty delivery.
  const ordersUnavailable = !!orderError || !ordersRaw;
  const orders: any[] = ordersUnavailable || invalidDate ? [] :
    ordersRaw.filter((o: HarvestOrder) => o.status !== "draft" && o.status !== "cancelled");
  const locked = new Set<string>((deliveriesRaw ?? []).filter((d:any) => d.closed_at || d.status==="finalized" || d.status==="closed").map((d:any) => d.restaurant_id));
  const agg = aggregateHarvest(orders.map(o => ({...o,locked:locked.has(o.restaurant?.id)})));
  // Where each ordered crop is picked, from the Planting Calendar.
  const pickSources = await loadPickSources(
    admin,
    agg.categories.flatMap((c) => c.rows.map((r) => r.itemId)),
    selected,
  );

  // restaurantId → orderId so the client can hit /api/orders/[orderId]/extras.
  const orderIdByRestaurant = extraDestinations(orders, locked);

  const extrasByRestaurant: Record<string, HarvestExtra[]> = {};
  for (const d of (deliveriesRaw ?? []) as any[]) {
    const lines = (d.delivery_items ?? [])
      .filter((di: any) => di.items && isAddedExtra(di))
      .map((di: any) => ({
        id: di.id,
        itemName: di.items.name,
        locked: !!(di.received_at || di.packed_at || di.dropped_at),
        version: di.field_version ?? null,
        quantity: Number(di.quantity ?? 0),
        unit: String(di.unit ?? "").toUpperCase(),
      }));
    if (lines.length > 0) {
      extrasByRestaurant[d.restaurant_id] = [
        ...(extrasByRestaurant[d.restaurant_id] ?? []),
        ...lines,
      ];
    }
  }

  return (
    <HarvestClient
      key={user.id+selected}
      preview={preview}
      revision={!orderError && !extrasError ? sheetRevision(ordersRaw ?? [],deliveriesRaw ?? []) : undefined}
      date={selected}
      invalidDate={invalidDate}
      datesUnavailable={datesUnavailable}
      ordersUnavailable={ordersUnavailable}
      extrasUnavailable={!!extrasError || !deliveriesRaw}
      catalogUnavailable={!!catalogError || !catalogRaw}
      orderDates={orderDates}
      dates={dates}
      restaurants={agg.restaurantsInPlay.map((r) => ({
        ...r,
        orderId: orderIdByRestaurant[r.id] ?? null,
      }))}
      categories={agg.categories}
      substitutions={crewSubstitutions(orders, selected)}
      pickSources={Object.fromEntries(Object.entries(pickSources).map(([id, s]) => [id, { where: s.where, whereEs: s.whereEs }]))}
      containers={agg.containers}
      itemCount={agg.itemCount}
      extrasByRestaurant={extrasByRestaurant}
      catalog={(catalogRaw ?? []) as { id: string; name: string; unit_type: string }[]}
      // Tasks first: a farm hand's day is the task list. Harvest is the
      // second tab, for the days they cover the pick (a date link opens it).
      initialTab={harvestTab(tabParam, dateParam)}
      today={today}
      todayTasks={board.todo}
      upcomingTasks={board.upcoming}
      doneTasks={board.done}
      meId={user.id}
    />
  );
}
