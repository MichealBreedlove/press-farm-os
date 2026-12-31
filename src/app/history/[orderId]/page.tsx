import Image from "next/image";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadLineSowDates } from "@/lib/planting-calendar/server";
import { formatDeliveryDate, formatDateTimePacific, minOrderableDatePacific } from "@/lib/utils";
import { ORDER_STATUS_LABELS, UNIT_LABELS } from "@/lib/constants";
import { formatSizeLabel } from "@/lib/leaf-sizes";
import { StatusPill } from "@/components/shared/StatusPill";
import { OrderActivity } from "@/components/shared/OrderActivity";
import type { OrderStatus, UnitType } from "@/types";

/**
 * /history/[orderId] — Chef order detail view (Server Component)
 *
 * Shows all ordered items, quantities requested vs. fulfilled, shortage notes.
 */
export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ placed?: string }>;
}) {
  const { orderId } = await params;
  const { placed } = await searchParams;
  const justPlaced = placed === "1";
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Fetch order with all items (RLS ensures chef can only see their restaurant's orders)
  const { data: order } = await supabase
    .from("orders")
    .select(`
      id,
      delivery_date,
      status,
      freeform_notes,
      submitted_at,
      created_at,
      restaurant_id,
      restaurants(name, slug),
      order_items(
        id,
        quantity_requested,
        quantity_fulfilled,
        is_shorted,
        shortage_reason,
        replacement_label,
        replacement_quantity,
        replacement_unit,
        unit_price_at_order,
        unit_type,
        size_label,
        color_key,
        variety_key,
        menu_section,
        notes,
        availability_items(
          id,
          status,
          item:items(
            id,
            name,
            category,
            unit_type
          )
        )
      )
    `)
    .eq("id", orderId)
    .single() as any;

  if (!order) {
    notFound();
  }

  // Activity timeline — order_audit rows for this order. Chef RLS scopes reads
  // to their own restaurant, so this only returns rows they're allowed to see.
  const { data: auditRows } = await supabase
    .from("order_audit")
    .select("id, order_id, restaurant_id, delivery_date, actor_id, actor_name, action, detail, created_at")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false }) as any;

  // Pull delivery_items for the same date+restaurant so we can surface
  // "extras" — produce Press Farm threw in that wasn't on the chef's order.
  // Chef RLS allows reading their own restaurant's deliveries.
  const { data: chefDelivery } = await supabase
    .from("deliveries")
    .select(`
      id, total_value,
      delivery_items (
        id, item_id, quantity, unit, unit_price, is_bonus,
        items ( id, name, unit_type )
      )
    `)
    .eq("delivery_date", order.delivery_date)
    .eq("restaurant_id", order.restaurant_id)
    .maybeSingle() as any;

  // A bonus can also be another portion of a crop the kitchen ordered.
  const orderedItemIds = new Set<string>(
    (order.order_items ?? []).map((oi: any) => oi.availability_items?.item?.id).filter(Boolean),
  );
  const extras = (chefDelivery?.delivery_items ?? [])
    .filter((di: any) => di.items && (di.is_bonus === true || !orderedItemIds.has(di.items.id)))
    .map((di: any) => ({
      id: di.id,
      itemName: di.items.name,
      quantity: Number(di.quantity ?? 0),
      unit: String(di.unit ?? "").toUpperCase(),
      unitPrice: di.unit_price != null ? Number(di.unit_price) : null,
    }));

  // Check if ordering is still open for this delivery date
  const { data: deliveryDateRow } = await supabase
    .from("delivery_dates")
    .select("ordering_open")
    .eq("date", order.delivery_date)
    .single() as any;

  const eventsAccount = order.restaurants?.slug === "events";
  const canEdit = !eventsAccount && order.delivery_date >= minOrderableDatePacific() &&
    ["submitted", "draft"].includes(order.status) &&
    deliveryDateRow?.ordering_open === true;

  const status = order.status as OrderStatus;
  const restaurant = (order.restaurants as any)?.name ?? "Restaurant";
  const orderItems = (order.order_items ?? []) as any[];

  // When each line's crop was sown, so a chef sees how long it took to grow.
  // The sow date only — never the row it came from (Micheal, 2026-12-07). The
  // order above was read through the chef's own client, so it is theirs; the
  // planting lookup needs the service role and returns just the short text.
  const sownByLine = await loadLineSowDates(
    createAdminClient(),
    orderItems.map((oi: any) => ({ id: oi.id as string, itemId: (oi.availability_items?.item?.id ?? null) as string | null })),
    order.delivery_date,
  );

  const hasShortages = orderItems.some((oi: any) => oi.is_shorted);

  return (
    <main className="min-h-screen bg-farm-cream pb-20">
      <header className="page-header no-wordmark flex items-center gap-3">
        <Link
          href="/history"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-white/70 hover:text-white -ml-2 text-2xl"
          aria-label="Back to history"
        >
          ‹
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-semibold truncate">
            {formatDeliveryDate(order.delivery_date)}
          </h1>
          <p className="text-sm text-white/80">{restaurant}</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {canEdit ? (
            <Link
              href={`/order?edit=${order.id}`}
              className="text-sm font-medium text-white border border-white/40 rounded-lg px-3 min-h-[44px] inline-flex items-center hover:bg-white/20 transition-colors"
            >
              Edit
            </Link>
          ) : (
            <Link
              href={eventsAccount ? "/events/order" : `/order?reorder=${order.id}`}
              className="text-sm font-medium text-white border border-white/40 rounded-lg px-3 min-h-[44px] inline-flex items-center hover:bg-white/20 transition-colors whitespace-nowrap"
              title={eventsAccount ? "Start a new Events order" : "Start a new order with these items"}
            >
              {eventsAccount ? "New event" : "Order again"}
            </Link>
          )}
          <StatusPill status={status} />
        </div>
      </header>

      <div className="px-4 py-4 space-y-4">
        {justPlaced && (
          <div className="rounded-2xl border border-farm-green/25 bg-farm-green-light/60 px-4 py-4 flex items-start gap-3">
            <Image
              width={48} height={48}
              src="/assets/pressfarm/logo/png/pressfarm-mandala-only.png"
              alt=""
              aria-hidden="true"
              className="w-12 h-12 object-contain flex-shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] tracking-[0.18em] uppercase text-farm-green font-semibold">Order submitted</p>
              <p className="text-sm text-farm-dark mt-1 leading-snug">
                Thank you — your order for <strong>{formatDeliveryDate(order.delivery_date)}</strong> is with Press Farm. A confirmation email is on its way.
              </p>
              <Link href="/order" className="inline-flex items-center mt-1 text-sm font-semibold text-farm-green hover:underline min-h-[44px]">
                Place another order →
              </Link>
            </div>
          </div>
        )}

        {/* Shortage warning banner — uses pf-master-orange to match the
            receiver dashboard's "short" status semantics. */}
        {hasShortages && (
          <div className="bg-pf-master-orange/[0.08] border border-pf-master-orange/30 rounded-xl px-4 py-3">
            <p className="text-sm font-medium text-pf-master-orange">
              Some items were shorted — see details below.
            </p>
          </div>
        )}

        {/* Order items */}
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-50">
            <p className="section-eyebrow with-flower text-farm-muted">Items · {orderItems.length}</p>
          </div>
          <ul className="divide-y divide-gray-50">
            {orderItems.map((oi: any) => {
              const availItem = oi.availability_items as any;
              const item = availItem?.item as any;
              if (!item) return null;

              // Prefer the chef's chosen unit (oi.unit_type). Fall back to
              // the item's first declared unit for legacy rows.
              const persistedUnit: string | null = oi.unit_type ?? null;
              const unit = (persistedUnit ?? String(item.unit_type ?? "").split(",")[0]?.trim() ?? "") as UnitType;
              const sizeLabel: string | null = oi.size_label ?? null;
              const colorKey: string | null = oi.color_key ?? null;
              const varietyKey: string | null = oi.variety_key ?? null;
              const isEvent = oi.menu_section === "events";
              const chefNote: string = typeof oi.notes === "string" ? oi.notes.trim() : "";
              const ordered = Number(oi.quantity_requested ?? 0);
              const fulfilled = oi.quantity_fulfilled != null ? Number(oi.quantity_fulfilled) : null;
              const isShorted = Boolean(oi.is_shorted);

              // Status mirrors the receiver dashboard — same model, same pills.
              let status: "ready" | "short" | "pending";
              if (isShorted) status = "short";
              else if (fulfilled != null) status = "ready";
              else status = "pending";

              return (
                <li key={oi.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-medium text-farm-dark truncate">
                          {item.name}
                          {(sizeLabel || colorKey || varietyKey) && (
                            <span className="ml-1.5 text-xs font-normal text-farm-muted">
                              {[
                                sizeLabel ? formatSizeLabel(sizeLabel, item.category) : null,
                                varietyKey ? varietyKey.split(",").join(" / ") : null,
                                colorKey ? colorKey.split(",").join(" / ") : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          )}
                        </p>
                        {isEvent && (
                          <span className="text-[9px] tracking-wider uppercase bg-pf-master-violet/[0.12] text-pf-master-violet px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                            Events
                          </span>
                        )}
                        {status === "short" && (
                          <span className="text-[9px] tracking-wider uppercase bg-pf-master-orange/[0.12] text-pf-master-orange px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                            Short
                          </span>
                        )}
                        {status === "ready" && (
                          <span className="text-[9px] tracking-wider uppercase bg-farm-green-light text-farm-green px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                            Ready
                          </span>
                        )}
                        {status === "pending" && (
                          <span className="text-[9px] tracking-wider uppercase bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                            Pending
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-farm-muted mt-0.5">
                        {UNIT_LABELS[unit] ?? unit}
                        {sownByLine[oi.id] && <span className="text-farm-green"> · {sownByLine[oi.id]}</span>}
                      </p>
                      {/* The chef's per-line note (order_items.notes) — so a
                          note typed on the form can be confirmed after
                          submitting, for chef and Events orders alike. */}
                      {chefNote && (
                        <p className="text-xs text-farm-muted italic mt-0.5 whitespace-pre-wrap break-words">
                          &ldquo;{chefNote}&rdquo;
                        </p>
                      )}
                      {isShorted && oi.shortage_reason && (
                        <p className="text-xs text-pf-master-orange mt-1 italic">
                          {oi.shortage_reason}
                        </p>
                      )}
                      {isShorted && oi.replacement_label && (
                        <p className="text-xs text-farm-green font-medium mt-1">
                          ↪ Sent instead: {oi.replacement_label}
                          {oi.replacement_quantity != null && (
                            <span className="text-farm-muted font-normal">
                              {" "}({Number(oi.replacement_quantity)}
                              {oi.replacement_unit ? ` ${String(oi.replacement_unit).toUpperCase()}` : ""})
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0">
                      {status === "short" && fulfilled != null ? (
                        <>
                          <p className="text-sm font-semibold text-pf-master-orange">
                            {fulfilled} of {ordered}
                          </p>
                          <p className="text-[10px] text-farm-muted">
                            short by {ordered - fulfilled}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm font-semibold text-farm-dark">
                          &times; {ordered}
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

        </div>

        {/* Extras — produce Press Farm threw in beyond the order. Uses the
            same pf-master-blue tone the receiver dashboard uses for "extra"
            so the visual semantics carry across roles. */}
        {extras.length > 0 && (
          <div className="bg-white rounded-2xl border border-pf-master-blue/15 overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-pf-master-blue/15 bg-pf-master-blue/[0.04]">
              <p className="text-[10px] tracking-[0.18em] uppercase text-pf-master-blue font-semibold">
                Extras Included · {extras.length}
              </p>
              <p className="text-xs text-farm-muted mt-0.5 leading-relaxed">
                Additional produce included with this delivery.
              </p>
            </div>
            <ul className="divide-y divide-farm-dark/5">
              {extras.map((extra: any) => (
                <li key={extra.id} className="px-4 py-3 flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-farm-dark truncate">{extra.itemName}</p>
                      <span className="text-[9px] tracking-wider uppercase bg-pf-master-blue/[0.12] text-pf-master-blue px-1.5 py-0.5 rounded font-semibold flex-shrink-0">
                        Extra
                      </span>
                    </div>
                  </div>
                  <p className="text-sm font-semibold text-farm-dark flex-shrink-0">
                    {extra.quantity} {extra.unit}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Freeform notes */}
        {order.freeform_notes && (
          <div className="card px-4 py-4">
            <p className="section-eyebrow with-flower text-farm-muted mb-1.5">Notes for Press Farm</p>
            <p className="text-sm text-farm-dark whitespace-pre-wrap">{order.freeform_notes}</p>
          </div>
        )}

        {/* Order metadata */}
        <div className="card px-4 py-4 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-farm-muted">Status</span>
            <span className="font-medium text-farm-dark">{ORDER_STATUS_LABELS[status]}</span>
          </div>
          {order.submitted_at && (
            <div className="flex justify-between text-sm">
              <span className="text-farm-muted">Submitted</span>
              <span className="font-medium text-farm-dark">
                {formatDateTimePacific(order.submitted_at)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-farm-muted">Order ID</span>
            <span className="font-mono text-xs text-farm-muted/70">{order.id.slice(0, 8)}</span>
          </div>
        </div>

        {/* Activity timeline — who did what, when. */}
        <OrderActivity entries={auditRows ?? []} />
      </div>
    </main>
  );
}

