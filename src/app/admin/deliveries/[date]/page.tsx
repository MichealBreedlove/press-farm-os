import { redirect } from "next/navigation";
import { deliveryListHref } from "@/lib/admin-order-links";
import type { Params } from "@/lib/admin-workspaces";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import DeliveryLogForm from "./DeliveryLogForm";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { resolveOrderUnitPrice } from "@/lib/pricing";

export default async function AdminDeliveryLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ date: string }>;
  searchParams: Promise<Params>;
}) {
  const { date } = await params;
  const { month } = await searchParams;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) redirect("/admin/orders?view=deliveries");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();

  // Load restaurants
  const { data: restaurants, error: restaurantError } = await admin
    .from("restaurants")
    .select("id, name")
    .order("name");

  // Load all items for the form — including archived ones, so existing
  // delivery rows that reference archived items can still resolve their
  // names. The DeliveryLogForm filters archived items out of the picker
  // so admins don't see them when adding new lines.
  // Independent reads — run together (this is the daily logging hot path).
  const [{ data: items, error: itemError }, { data: existingDeliveries, error: logError }, { data: rawOrders, error: orderError }] = await Promise.all([
    admin
      .from("items")
      .select("id, name, category, unit_type, default_price, unit_prices, size_prices, size, is_archived")
      .order("category")
      .order("name"),
    // Existing deliveries for this date (already logged)
    admin
      .from("deliveries")
      .select(`
        id, restaurant_id, status, notes, total_value, closed_at, updated_at,
        delivery_items (
          id, item_id, quantity, unit, unit_price, line_total, size_label, is_bonus, bonus_note
        )
      `)
      .eq("delivery_date", date),
    // Fulfilled orders for this date (pre-populate source).
    // order_items → availability_items → items, so we join through.
    admin
      .from("orders")
      .select(`
        id, restaurant_id, status,
        order_items (
          quantity_requested, quantity_fulfilled, is_shorted, unit_price_at_order, unit_type, size_label,
          availability_items (
            item:items (id, name, unit_type, default_price, unit_prices, size_prices)
          )
        )
      `)
      .eq("delivery_date", date)
      .in("status", ["fulfilled", "in_progress", "submitted"]),
  ]);

  // A failed read must not present a fresh log over an existing delivery.
  if (logError || restaurantError || itemError || orderError) throw new Error("Could not load delivery logs. Please reload before editing.");

  // Flatten the structure for the form: order_items[].item_id, quantity_ordered, quantity_fulfilled, unit, unit_price
  const orders = (rawOrders ?? []).map((o: any) => ({
    id: o.id,
    restaurant_id: o.restaurant_id,
    status: o.status,
    order_items: (o.order_items ?? []).map((oi: any) => {
      const item = oi.availability_items?.item;
      // unit_type may be comma-separated ("sm,lg") for multi-unit items.
      // Prefer the unit the chef actually chose (oi.unit_type, persisted
      // since the multi-unit order form shipped); fall back to the item's
      // first declared unit for legacy rows. delivery_items.unit has a
      // CHECK constraint on a single code, so we never pass a list here.
      const firstUnit = String(item?.unit_type ?? "")
        .split(",").map((u: string) => u.trim()).filter(Boolean)[0] ?? "ea";
      const chosenUnit = (oi.unit_type ?? "").trim() || firstUnit;
      // Resolve the pre-fill price: prefer the price stamped on the order
      // line (locks the price as of order time, even if the catalog changes
      // later), then the canonical catalog precedence — size_prices[size] →
      // unit_prices[unit] → default_price → 0 — via the same resolver the
      // order-submit path uses. (The old hand-rolled fallback skipped the
      // size tier, under-pricing size-priced items on legacy lines with no
      // stamped price.)
      const fallbackPrice = resolveOrderUnitPrice(
        {
          unitPrices: (item?.unit_prices ?? {}) as Record<string, number>,
          defaultPrice: typeof item?.default_price === "number" ? item.default_price : null,
          sizePrices: (item?.size_prices ?? null) as Record<string, number> | null,
        },
        chosenUnit,
        oi.size_label ?? null,
      );
      return {
        item_id: item?.id,
        quantity_ordered: oi.quantity_requested,
        quantity_fulfilled: oi.is_shorted ? (oi.quantity_fulfilled ?? 0) : oi.quantity_fulfilled,
        unit: chosenUnit,
        unit_price: oi.unit_price_at_order ?? fallbackPrice,
        size_label: oi.size_label ?? null,
      };
    }).filter((oi: any) => oi.item_id),
  }));

  const dateLabel = new Date(date + "T00:00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return (
    <main className="pb-24">
      <header className="page-header">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="page-title">Log Delivery</h1>
            <p className="text-xs text-white/60">
              {dateLabel}
            </p>
          </div>
        </div>
      </header>
      <EditorialHero
        eyebrow={dateLabel}
        title="Log Delivery"
        subtitle="Record actual quantities + bonus items per restaurant"
        flower="marigold"
        backHref={deliveryListHref(date, month)}
      />

      <DeliveryLogForm
        date={date}
        restaurants={restaurants ?? []}
        items={(items ?? []).map((it) => ({
          ...it,
          // JSONB columns arrive as `Json`; the price maps are always
          // {unit|size: number} objects in practice (enforced by the item
          // editor), narrowed here at the server/client boundary.
          unit_prices: (it.unit_prices ?? {}) as Record<string, number>,
          size_prices: (it.size_prices ?? {}) as Record<string, number>,
        }))}
        existingDeliveries={existingDeliveries ?? []}
        orders={orders ?? []}
      />
    </main>
  );
}
