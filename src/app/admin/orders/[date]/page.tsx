import { previewOnly } from "@/lib/operations/preview";
import { sheetRevision } from "@/lib/field/revision";
import { buildHandoffs } from "@/lib/field/handoffs";
import { createClient } from "@/lib/supabase/server";
import { formatDeliveryDate, formatTimePacific, cn } from "@/lib/utils";
import { laneStyle } from "@/lib/lanes";
import type { KitchenEdits } from "./KitchenHandoff";
import { FulfillButton } from "./FulfillButton";
import { EditOrderLink } from "./EditOrderLink";
import { PickProgressBadge } from "./PickProgressBadge";
import { DeleteOrderButton } from "./DeleteOrderButton";
import { InlineShortageRow } from "./InlineShortageRow";
import { AdminHarvestChecklist } from "./AdminHarvestChecklist";
import { aggregateHarvest } from "@/lib/harvest";
import { PrintButton } from "./PrintButton";
import { SendToReceiverBar } from "./SendToReceiverBar";
import { createAdminClient } from "@/lib/supabase/admin";
import { StatusPill } from "@/components/shared/StatusPill";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { EmptyState } from "@/components/shared/EmptyState";
import { OrderActivity } from "@/components/shared/OrderActivity";
import Link from "next/link";
import { loadOrderTraces } from "@/lib/planting-calendar/server";
import type { OrderStatus, OrderAudit } from "@/types";

interface AdminOrdersByDatePageProps {
  params: Promise<{ date: string }>;
}

/**
 * /admin/orders/[date] — Full order detail for a specific delivery date (server component)
 *
 * Shows all orders for the date, item-by-item, with shortage highlighting.
 */
export default async function AdminOrdersByDatePage({ params }: AdminOrdersByDatePageProps) {
  const { date } = await params;
  const supabase = await createClient();

  const admin = createAdminClient();
  const preview = previewOnly();

  // All five queries are independent of each other — run them in parallel
  // (this page is the daily pick-and-pack hot path; serially they cost
  // ~5 round-trips).
  const [
    { data: {user} },
    { data: ordersRaw, error:orderError },
    { data: catalogRaw },
    { data: deliveriesRaw, error:deliveryError },
    { data: auditRaw },
    { count: activeReceiverCount },
  ] = await Promise.all([
    supabase.auth.getUser(),
    // Orders with full item detail
    (supabase as any)
      .from("orders")
      .select(`
        id, delivery_date, status, updated_at, freeform_notes, submitted_at, last_edited_by, last_edited_at,
        event_date, event_name,
        restaurant:restaurants(id, name),
        chef:profiles!orders_chef_id_fkey(id, full_name),
        edited_by:profiles!orders_last_edited_by_fkey(id, full_name),
        order_items(
          id, updated_at, received_at, ${preview ? "" : "field_version, pick_credit, packed_at, dropped_at,"}
          quantity_requested, quantity_fulfilled, is_shorted, shortage_reason, unit_type, size_label, color_key, variety_key, menu_section, picked_at, notes,
          replacement_item_id, replacement_label, replacement_quantity, replacement_unit,
          availability_item:availability_items(
            id,
            item:items(id, name, category, unit_type)
          )
        )
      `)
      .eq("delivery_date", date),
    // Catalog for the AddExtraRow picker — non-archived items, lightweight
    // columns only. Admin client so RLS doesn't filter by chef-restaurant linkage.
    (admin as any)
      .from("items")
      .select("id, name, category, unit_type, default_price, unit_prices")
      .eq("is_archived", false)
      .order("name"),
    // Explicit bonus lines belong to one kitchen and date, across all events.
    (admin as any)
      .from("deliveries")
      .select(`
        id, restaurant_id, delivery_date, status, closed_at, closed_by_name,
        delivery_items (
          received_at, ${preview ? "" : "field_version, packed_at, dropped_at,"}
          id, item_id, quantity, unit, unit_price, is_bonus,
          items ( id, name, unit_type, category )
        )
      `)
      .eq("delivery_date", date),
    // Activity timeline rows for every order on this date (admin client =
    // all restaurants). Grouped by order_id below for per-card rendering.
    (admin as any)
      .from("order_audit")
      .select("id, order_id, restaurant_id, delivery_date, actor_id, actor_name, action, detail, created_at")
      .eq("delivery_date", date)
      .order("created_at", { ascending: false }),
    // Active-receiver count — for the empty-state banner that surfaces the
    // gap BEFORE pick-and-pack (so admin can invite a receiver before
    // wasting time annotating shortages).
    (admin as any)
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "receiver")
      .eq("is_active", true),
  ]);

  if (orderError || deliveryError || !ordersRaw || !deliveriesRaw || !user) return (
    <main id="main" className="p-6">
      <p role="alert">Could not confirm the orders and delivery status. Reload this day before packing.</p>
      <Link href="/admin/orders" className="block py-4 underline">Return to orders</Link>
    </main>
  );
  const locked = new Set(deliveriesRaw.filter((d:any) => d.closed_at || d.status === "finalized" || d.status === "closed").map((d:any) => d.restaurant_id));
  const orders: any[] = ordersRaw.map((o:any) => ({ ...o, locked:locked.has(o.restaurant?.id) }));
  const revision = sheetRevision(ordersRaw,deliveriesRaw);
  const handoffs = buildHandoffs(orders,deliveriesRaw);
  const catalogItems = catalogRaw ?? [];

  const auditByOrder = new Map<string, OrderAudit[]>();
  for (const row of (auditRaw ?? []) as OrderAudit[]) {
    if (!row.order_id) continue;
    const list = auditByOrder.get(row.order_id) ?? [];
    list.push(row);
    auditByOrder.set(row.order_id, list);
  }

  // Extras go to one kitchen delivery, never to every order for that kitchen.
  const extraOrders:Record<string,string> = {};
  for (const order of orders) {
    const kitchen = order.restaurant?.id;
    if (!kitchen || order.locked || !["submitted","in_progress"].includes(order.status)) continue;
    if (!extraOrders[kitchen] || order.id < extraOrders[kitchen]) extraOrders[kitchen] = order.id;
  }

  // ── Combined harvest grid + pick progress ──
  // Roll up every order_item across every restaurant into (item, container)
  // buckets for the harvest grid at the top of the page — what to grab from
  // the field before the per-restaurant pack split. Shared with the
  // harvester portal (/harvest) via src/lib/harvest.ts.
  const {
    restaurantsInPlay,
    categories: harvestCategories,
    containers: harvestContainers,
    itemCount: harvestItemCount,
    totalLines,
    resolvedLines,
    submittedOrderCount,
  } = aggregateHarvest(orders);

  // Where each ordered crop is picked, from the Planting Calendar — and a
  // note when the calendar holds the crop but has nothing in harvest for it.
  // Each line also says which row it came from: the planting its pick was
  // recorded against, or the only one in harvest. Place and sow date only.
  const { sources: pickSources, traces: lineTrace } = await loadOrderTraces(
    admin,
    orders.flatMap((o: any) =>
      (o.order_items ?? []).map((oi: any) => ({ id: oi.id as string, itemId: (oi.availability_item?.item?.id ?? null) as string | null })),
    ),
    date,
  );

  // Each order line has one editor in the kitchen where it is packed. Keep
  // order history available even when an order is outside today's handoff.
  const kitchenLines = new Set(handoffs.flatMap(g => g.lines.filter(l => !l.bonus).map(l => l.id)));
  const edits: KitchenEdits = { lines: {}, catalog: catalogItems };
  for (const order of orders) {
    for (const oi of order.order_items ?? []) {
      const item = oi.availability_item?.item;
      edits.lines[oi.id] = {
        orderId: order.id, event: order.event_name ?? null,
        canEdit: !preview && !order.locked && !oi.dropped_at && !oi.received_at &&
          order.status !== "fulfilled" && order.status !== "cancelled" && order.status !== "draft",
        item: {
          id: oi.id,
          itemName: item?.name ?? "Unknown item",
          category: item?.category ?? "other",
          unitType: (oi.unit_type ?? "").trim() || String(item?.unit_type ?? "")
            .split(",").map((u: string) => u.trim()).find(Boolean) || "",
          sizeLabel: oi.size_label ?? null,
          colorKey: oi.color_key ?? null,
          varietyKey: oi.variety_key ?? null,
          isEvent: oi.menu_section === "events",
          notes: oi.notes ?? null,
          trace: lineTrace[oi.id] ?? null,
          quantityRequested: oi.quantity_requested,
          quantityFulfilled: oi.quantity_fulfilled,
          isShorted: oi.is_shorted,
          shortageReason: oi.shortage_reason,
          fieldVersion: oi.field_version ?? null,
          pickedAt: oi.picked_at ?? null,
          packed: !!oi.packed_at,
          replacementItemId: oi.replacement_item_id ?? null,
          replacementLabel: oi.replacement_label ?? null,
          replacementQuantity: oi.replacement_quantity ?? null,
          replacementUnit: oi.replacement_unit ?? null,
        },
      };
    }
  }

  // Per-order picked counts for the restaurant-card header badges
  const orderProgress = new Map<string, { picked: number; total: number; shorted: number }>();
  for (const order of orders) {
    const items = order.order_items ?? [];
    orderProgress.set(order.id, {
      total: items.length,
      picked: items.filter((oi: any) => oi.picked_at && !oi.is_shorted).length,
      shorted: items.filter((oi: any) => oi.is_shorted).length,
    });
  }

  return (
    <main>
      <header className="page-header sticky top-0 z-30 print:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/admin/orders"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white/70 hover:text-white -ml-2"
              aria-label="Back to orders"
            >
              ←
            </Link>
            <h1 className="page-title">Orders</h1>
          </div>
          <PrintButton />
        </div>
      </header>
      <div className="print:hidden">
        <EditorialHero
          eyebrow={formatDeliveryDate(date)}
          title="Harvest & Packing"
          subtitle={`${restaurantsInPlay.length} restaurant${restaurantsInPlay.length !== 1 ? "s" : ""} ordering for this date`}
          flower="squash-blossom"
          backHref="/admin/orders"
        />
      </div>

      {/* Print-only header — the combined page prints as the harvest list. */}
      <div className="hidden print:block px-4 py-4">
        <h1 className="text-xl font-bold">HARVEST LIST — {formatDeliveryDate(date)}</h1>
        <p className="text-sm text-farm-muted/90">
          {harvestItemCount} item{harvestItemCount === 1 ? "" : "s"}
          {restaurantsInPlay.length > 0 && (
            <> · {restaurantsInPlay.map((r) => r.name).join(" / ")}</>
          )}
        </p>
      </div>

      <div className="px-4 py-4 max-w-3xl mx-auto space-y-5 pb-32 print:py-2 print:space-y-4">
        {/* Combined harvest grid — what to grab from the field before the
            per-restaurant pack split. One row per (crop, container) with a
            column per restaurant. This is the print artifact; the
            interactive per-restaurant workflow below is hidden on print. */}
          <AdminHarvestChecklist extraOrders={extraOrders} extraItems={catalogItems}
            key={user.id+date}
            date={date} actor={user.id} revision={revision} preview={preview} handoffs={handoffs} edits={edits}
            lineOrders={Object.fromEntries(orders.flatMap((o: any) => (o.order_items ?? []).map((line: any) => [line.id, o.id])))}
            restaurants={restaurantsInPlay}
            categories={harvestCategories}
            containers={harvestContainers}
            sources={pickSources}
          />

        {/* Interactive per-restaurant workflow — screen only. Printing the
            page produces just the harvest grid above. */}
        <div className="print:hidden space-y-6">
        {/* Empty-receiver banner — shown only when there are orders to pick
            (otherwise it'd be noise on a "no orders yet" date). Surfaces
            the gap BEFORE pick-and-pack starts so admin can invite a
            receiver without losing context later. */}
        {orders.length > 0 && (activeReceiverCount ?? 0) === 0 && (
          <div className="bg-amber-50 border border-amber-100 rounded-xl p-4">
            <p className="text-sm font-semibold text-amber-800">No active receivers</p>
            <p className="text-xs text-amber-700 mt-1 leading-relaxed">
              The &quot;Finish &amp; Send to Receiver&quot; button needs at least one active
              receiver account.{" "}
              <Link href="/admin/settings/users" className="underline font-medium">
                Invite a receiver
              </Link>
              {" "}so they get today&apos;s incoming summary by email.
            </p>
          </div>
        )}

        {orders.length === 0 && (
          <EmptyState
            flower="pea-flower"
            title="No orders yet"
            body="Chefs haven't placed orders for this date yet. They'll show up here once submitted."
            cta={{ label: "Check availability", href: "/admin/availability" }}
          />
        )}

        {/* One box, one line per order. What isn't needed while picking folds away. */}
        {orders.length > 0 && <section aria-label="Orders" className="divide-y divide-farm-dark/10 rounded-xl border border-farm-dark/15 bg-white">
          {orders.map((order) => {
            const history = (order.order_items ?? []).filter((oi: { id:string }) => !kitchenLines.has(oi.id));
            const progress = orderProgress.get(order.id) ?? { picked: 0, total: 0, shorted: 0 };
            const activity = auditByOrder.get(order.id) ?? [];
            const canAct = !preview && !order.locked;
            const name = order.restaurant?.name ?? "Restaurant";
            return (
              <div key={order.id} className="px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className={cn("min-w-0 border-l-2 pl-2 text-base font-semibold text-farm-dark", laneStyle(order.restaurant?.name).border)}>
                    {name}
                    {order.event_name && <span className="block text-sm font-normal text-pf-master-violet">
                      {order.event_name}{order.event_date ? ` · event ${formatDeliveryDate(order.event_date)}` : ""}
                    </span>}
                  </h2>
                  <PickProgressBadge orderId={order.id} picked={progress.picked} shorted={progress.shorted} total={progress.total} />
                  <StatusPill status={order.status as OrderStatus} />
                  {canAct && order.status !== "fulfilled" && order.status !== "cancelled" &&
                    <div className="ml-auto"><FulfillButton orderId={order.id} currentStatus={order.status} /></div>}
                </div>
                {order.freeform_notes && <p className="mt-1 whitespace-pre-wrap break-words rounded bg-farm-cream/60 px-2 py-1 text-sm text-farm-dark">
                  <strong>Chef note:</strong> {order.freeform_notes}
                </p>}
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm text-farm-muted">
                    {canAct ? "Edit, delete or see activity" : "Order details"}
                  </summary>
                  <p className="text-xs text-farm-muted">
                    {order.chef?.full_name ?? "Chef"} · {order.submitted_at ? formatTimePacific(order.submitted_at) : "Not submitted"} · {progress.total} item{progress.total === 1 ? "" : "s"}
                    {order.edited_by?.full_name && order.last_edited_by && order.last_edited_by !== order.chef?.id &&
                      <> · last edited by {order.edited_by.full_name}{order.last_edited_at && <> at {formatTimePacific(order.last_edited_at)}</>}</>}
                  </p>
                  {canAct && <div className="flex items-center gap-4 py-1">
                    <EditOrderLink href={`/admin/orders/${date}/${order.id}/edit`} />
                    <DeleteOrderButton orderId={order.id} restaurantName={order.restaurant?.name ?? "this"} />
                  </div>}
                  {history.map(({id}: {id:string}) =>
                    <InlineShortageRow key={id} orderId={order.id} orderItem={edits.lines[id].item}
                      canEdit={false} catalogItems={[]} />)}
                  {activity.length > 0 && <OrderActivity entries={activity} bare className="px-0" />}
                </details>
              </div>
            );
          })}
        </section>}
        </div>

      </div>

      {/* Sticky hand-off bar — only renders when there are orders to
          process. Tracks pick + shortage progress and fires the
          send-to-receiver flow (status bump + email). Screen only. */}
      <div className="print:hidden">
        {!preview && <SendToReceiverBar
          date={date}
          actor={user.id}
          totalLines={totalLines}
          resolvedLines={resolvedLines}
          submittedOrderCount={submittedOrderCount}
        />}
      </div>
    </main>
  );
}
