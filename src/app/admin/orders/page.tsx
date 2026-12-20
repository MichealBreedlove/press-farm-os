import { createClient } from "@/lib/supabase/server";
import { formatDeliveryDate, formatTimePacific, todayPacific, cn } from "@/lib/utils";
import { laneStyle } from "@/lib/lanes";
import { DateNav } from "./DateNav";
import { OrderingToggle } from "./OrderingToggle";
import { RestaurantWordmark } from "@/components/shared/RestaurantWordmark";
import { StatusPill } from "@/components/shared/StatusPill";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { EmptyState } from "@/components/shared/EmptyState";
import Link from "next/link";
import { Fragment } from "react";
import { fetchAllRows } from "@/lib/fetch-all";
import type { OrderStatus } from "@/types";
import { ExplorerView } from "./ExplorerView";
import { OrdersViewSwitch } from "./OrdersViewSwitch";

interface AdminOrdersPageProps {
  searchParams: Promise<{
    date?: string;
    status?: string;
    view?: string;
    when?: string;
    period?: string | string[];
    restaurant?: string | string[];
    q?: string | string[];
    from?: string | string[];
    to?: string | string[];
  }>;
}

/**
 * /admin/orders — Orders (server component)
 *
 * Two views on one route, switched by ?view=:
 *   - "date" (default): orders for the next upcoming (or selected) delivery
 *     date. Per-restaurant order cards, date switcher, open/close toggle.
 *   - "explore": period / restaurant / item filters with per-item rollups
 *     and an order browser (the former /admin/orders/explorer).
 */
export default async function AdminOrdersPage({ searchParams }: AdminOrdersPageProps) {
  const sp = await searchParams;
  const { date: dateParam, status: statusFilter } = sp;
  const view = sp.view === "explore" ? "explore" : "date";
  const supabase = await createClient();

  if (sp.view === "pending") {
    const today = todayPacific();
    const when = sp.when === "overdue" || sp.when === "upcoming" ? sp.when : "all";
    const { data: pending, error } = await fetchAllRows((lo, hi) => {
      let q = (supabase as any).from("orders")
        .select("id, delivery_date, status, restaurant:restaurants(name)")
        .in("status", ["submitted", "in_progress"]);
      if (when === "overdue") q = q.lt("delivery_date", today);
      if (when === "upcoming") q = q.gt("delivery_date", today);
      return q.order("delivery_date").order("id").range(lo, hi);
    });
    const groups = new Map<string, any[]>();
    for (const order of pending) {
      const rows = groups.get(order.delivery_date) ?? [];
      rows.push(order);
      groups.set(order.delivery_date, rows);
    }
    return (
      <main className="pb-24">
        <header className="page-header"><h1 className="page-title">Pending Orders</h1></header>
        <section className="max-w-3xl mx-auto px-4 py-6 space-y-4">
          <Link href="/admin/orders" className="text-sm underline">Browse orders by date</Link>
          <nav className="flex flex-wrap gap-3" aria-label="Pending order period">
            {(["all", "overdue", "upcoming"] as const).map(filter => (
              <Link key={filter} href={`/admin/orders?view=pending&when=${filter}`} aria-current={filter === when ? "page" : undefined}
                className={`rounded-lg px-3 py-2 min-h-[44px] ${filter === when ? "bg-farm-dark text-white" : "bg-farm-cream"}`}>
                {filter === "all" ? "All pending" : filter === "overdue" ? "Overdue" : "Upcoming"}
              </Link>
            ))}
          </nav>
          {error ? <p role="alert">Could not load pending orders. Refresh to retry.</p> :
            groups.size === 0 ? <p>No pending orders in this period.</p> :
            Array.from(groups, ([date, rows]) => (
              <section key={date} className="card p-4 space-y-2">
                <Link className="font-semibold underline" href={`/admin/orders/${date}`}>{formatDeliveryDate(date)} · {rows.length} {rows.length === 1 ? "order" : "orders"}</Link>
                <ul className="space-y-1">{rows.map(o => <li key={o.id}>{o.restaurant?.name ?? "Restaurant"} · {o.status === "in_progress" ? "In progress" : "Submitted"}</li>)}</ul>
              </section>
            ))}
        </section>
      </main>
    );
  }

  if (view === "explore") {
    return (
      <main className="pb-24">
        <header className="page-header sticky top-0 z-30">
          <h1 className="page-title">Orders</h1>
        </header>
        <EditorialHero
          eyebrow="Daily Operations"
          title="Orders"
          subtitle="Filter by period and restaurant · see what was ordered · track how much of any item you brought in"
          flower="gem-marigold"
          backHref="/admin/dashboard"
        />
        <div className="px-4 pt-4 max-w-3xl mx-auto">
          <OrdersViewSwitch view="explore" />
        </div>
        <ExplorerView searchParams={sp} />
      </main>
    );
  }

  // Farm-local today — UTC flips at 4–5pm Pacific and would skip "today"
  // in the default-date pick during the evening ordering window.
  const today = todayPacific();

  // If filtering by status (e.g., from dashboard "Pending Orders" card),
  // jump to the date of the first matching order
  let effectiveDateParam = dateParam;
  if (!effectiveDateParam && statusFilter) {
    const { data: firstMatch } = await (supabase as any)
      .from("orders")
      .select("delivery_date")
      .eq("status", statusFilter)
      .order("delivery_date", { ascending: false })
      .limit(1)
      .single();
    if (firstMatch?.delivery_date) effectiveDateParam = firstMatch.delivery_date;
  }

  // Delivery dates (drives the active-date pick below) and the restaurant
  // list (independent) — fetched in parallel.
  const [{ data: allDates }, { data: restaurantsRaw }] = await Promise.all([
    (supabase as any)
      .from("delivery_dates")
      .select("id, date, ordering_open")
      .order("date", { ascending: true }),
    (supabase as any)
      .from("restaurants")
      .select("id, name")
      .order("name", { ascending: true }),
  ]);

  const dates: { id: string; date: string; ordering_open: boolean }[] = allDates ?? [];
  const restaurants: { id: string; name: string }[] = restaurantsRaw ?? [];

  // Determine active date: param > status-derived > next upcoming > most recent
  let activeDate: string;
  if (effectiveDateParam && dates.find((d) => d.date === effectiveDateParam)) {
    activeDate = effectiveDateParam;
  } else {
    const upcoming = dates.find((d) => d.date >= today);
    activeDate = upcoming?.date ?? dates[dates.length - 1]?.date ?? today;
  }

  const activeDateRecord = dates.find((d) => d.date === activeDate);
  const activeDateIndex = dates.findIndex((d) => d.date === activeDate);
  const prevDate = activeDateIndex > 0 ? dates[activeDateIndex - 1].date : null;
  const nextDate = activeDateIndex < dates.length - 1 ? dates[activeDateIndex + 1].date : null;

  // Fetch orders for active date with restaurant, chef, and item count
  const { data: ordersRaw } = await (supabase as any)
    .from("orders")
    .select(`
      id, delivery_date, status, freeform_notes, submitted_at, last_edited_by, last_edited_at,
      event_date, event_name,
      restaurant:restaurants(id, name),
      chef:profiles!orders_chef_id_fkey(id, full_name),
      edited_by:profiles!orders_last_edited_by_fkey(id, full_name),
      order_items(id, is_shorted, notes)
    `)
    .eq("delivery_date", activeDate);

  const orders: any[] = ordersRaw ?? [];

  // Count submitted vs fulfilled orders for the current date
  const submittedCount = orders.filter((o) => o.status === "submitted").length;
  const fulfilledCount = orders.filter((o) => o.status === "fulfilled").length;
  const orderSummary =
    orders.length === 0
      ? "No orders yet for this date"
      : `${submittedCount} pending · ${fulfilledCount} fulfilled · ${orders.length} total`;

  return (
    <main>
      <header className="page-header sticky top-0 z-30">
        <h1 className="page-title">Orders</h1>
        <DateNav
          currentDate={activeDate}
          prevDate={prevDate}
          nextDate={nextDate}
          formattedDate={formatDeliveryDate(activeDate)}
        />
      </header>
      <EditorialHero
        eyebrow="Daily Operations"
        title="Orders"
        subtitle={orderSummary}
        flower="squash-blossom"
        backHref="/admin/dashboard"
      />

      <div className="px-4 py-6 max-w-3xl mx-auto space-y-4">
        <OrdersViewSwitch view="date" dateParam={activeDate} />
        {restaurants.map((restaurant) => {
          // A restaurant can have MORE than one order for a date only for the
          // Events team — they place a separate order per event (migration 070).
          // Every other restaurant is capped at one by the partial unique index.
          const rOrders = orders.filter((o) => o.restaurant?.id === restaurant.id);

          if (rOrders.length === 0) {
            return (
              <div
                key={restaurant.id}
                className={cn("card p-4 border-l-2", laneStyle(restaurant.name).border)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2">
                      <span className={cn("w-2 h-2 rounded-full flex-shrink-0", laneStyle(restaurant.name).dot)} aria-hidden="true" />
                      <RestaurantWordmark name={restaurant.name} size="md" />
                    </h3>
                    <p className="text-sm text-farm-muted mt-0.5">Awaiting order</p>
                  </div>
                  <span className="badge-gray">
                    Not submitted
                  </span>
                </div>
              </div>
            );
          }

          return (
            <Fragment key={restaurant.id}>
              {rOrders.map((order) => {
                const itemCount = order.order_items?.length ?? 0;
                const shortedCount = order.order_items?.filter((i: any) => i.is_shorted).length ?? 0;

                // Show "last edited by X" only when someone other than the original
                // creator touched it (individual accountability across staff).
                const editedByName = order.edited_by?.full_name ?? null;
                const showEdited =
                  editedByName && order.last_edited_by && order.last_edited_by !== order.chef?.id;
                const editedTime = order.last_edited_at
                  ? formatTimePacific(order.last_edited_at)
                  : null;

                return (
                  <Link
                    key={order.id}
                    href={`/admin/orders/${activeDate}`}
                    className={cn("block card-interactive p-4 border-l-2", laneStyle(restaurant.name).border)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="flex items-center gap-2">
                          <span className={cn("w-2 h-2 rounded-full flex-shrink-0", laneStyle(restaurant.name).dot)} aria-hidden="true" />
                          <RestaurantWordmark name={restaurant.name} size="md" />
                        </h3>
                        {order.event_name && (
                          <p className="text-sm text-pf-master-violet font-medium mt-0.5">
                            {order.event_name}
                            {order.event_date ? ` · event ${formatDeliveryDate(order.event_date)}` : ""}
                          </p>
                        )}
                        <p className="text-sm text-farm-muted mt-0.5">
                          {order.chef?.full_name ?? "Chef"} ·{" "}
                          {order.submitted_at
                            ? formatTimePacific(order.submitted_at)
                            : "Not submitted"}
                        </p>
                        {showEdited && (
                          <p className="text-xs text-farm-muted/80 mt-0.5">
                            last edited by {editedByName}
                            {editedTime && <> at {editedTime}</>}
                          </p>
                        )}
                      </div>
                      <StatusPill status={order.status as OrderStatus} />
                    </div>

                    <div className="flex gap-4 mt-3 text-sm text-farm-muted">
                      <span>{itemCount} {itemCount === 1 ? "item" : "items"}</span>
                      {shortedCount > 0 && (
                        <span className="text-orange-600">{shortedCount} shorted</span>
                      )}
                      {(order.freeform_notes ||
                        (order.order_items ?? []).some((oi: any) => oi.notes)) && (
                        <span className="text-farm-green">Has notes</span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </Fragment>
          );
        })}

        {restaurants.length === 0 && (
          <EmptyState
            flower="chive-blossom"
            title="No restaurants found"
            body="Once restaurants are set up, their orders for each delivery date appear here."
            cta={{ label: "Manage users", href: "/admin/settings/users" }}
          />
        )}

        {/* Actions */}
        <div className="pt-2 space-y-3">
          {activeDateRecord && (
            <OrderingToggle
              deliveryDateId={activeDateRecord.id}
              orderingOpen={activeDateRecord.ordering_open}
            />
          )}
        </div>
      </div>
    </main>
  );
}
