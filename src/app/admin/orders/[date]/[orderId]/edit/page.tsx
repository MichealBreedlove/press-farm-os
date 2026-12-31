import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDeliveryDate, todayPacific } from "@/lib/utils";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { AdminOrderEditor, type EditorLine, type CatalogItem, type DeliveryDateOption } from "./AdminOrderEditor";

// Always read live data. This page only uses the service-role client (no
// cookies), so without this Next's data cache replays the first load —
// a second edit then started from the copy taken before the first one.
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ date: string; orderId: string }>;
}

/**
 * /admin/orders/[date]/[orderId]/edit — Admin full order editor.
 *
 * Loads any restaurant's order (service-role, RLS-bypassing), the catalog for
 * the add-item picker, and the list of delivery dates for the date selector,
 * then hands off to the interactive client editor. The matching PUT route at
 * /api/orders/[orderId]/edit applies the changes (date move + merge, line
 * qty edits, removals, additions, notes).
 */
export default async function AdminOrderEditPage({ params }: PageProps) {
  const { date, orderId } = await params;
  const admin = createAdminClient();

  const today = todayPacific();

  const [{ data: order }, { data: catalogRaw }, { data: datesRaw }] = await Promise.all([
    (admin as any)
      .from("orders")
      .select(
        `
        id, delivery_date, status, freeform_notes, event_date, submitted_at, last_edited_at,
        restaurant:restaurants(id, name),
        order_items(
          id, quantity_requested, unit_type, size_label, color_key, variety_key, notes, menu_section, field_version,
          availability_item:availability_items(
            id, item:items(id, name, category, unit_type, size)
          )
        )
      `,
      )
      .eq("id", orderId)
      .single(),
    (admin as any)
      .from("items")
      .select("id, name, category, unit_type, size, default_price, unit_prices")
      .eq("is_archived", false)
      .order("name"),
    // Delivery dates for the move picker: a small window around today plus the
    // order's own date (which may be in the past for a historical edit).
    (admin as any)
      .from("delivery_dates")
      .select("date, day_of_week, ordering_open")
      .gte("date", today)
      .order("date", { ascending: true })
      .limit(60),
  ]);

  if (!order) notFound();

  const splitSizes = (value: unknown): string[] =>
    String(value ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);

  const lines: EditorLine[] = (order.order_items ?? []).map((oi: any) => {
    const item = oi.availability_item?.item;
    const unit =
      (oi.unit_type ?? "").trim() ||
      String(item?.unit_type ?? "")
        .split(",")
        .map((u: string) => u.trim())
        .filter(Boolean)[0] ||
      "";
    return {
      id: oi.id,
      itemName: [item?.name ?? "Unknown item", oi.color_key, oi.variety_key].filter(Boolean).join(" · "),
      note: oi.notes ?? null,
      category: item?.category ?? "other",
      unit,
      sizeLabel: oi.size_label ?? null,
      sizeOptions: splitSizes(item?.size),
      isEvent: oi.menu_section === "events",
      quantity: Number(oi.quantity_requested ?? 0),
    };
  });

  const catalog: CatalogItem[] = (catalogRaw ?? []).map((it: any) => ({
    id: it.id,
    name: it.name,
    category: it.category,
    unit_type: it.unit_type ?? "",
    sizes: splitSizes(it.size),
    default_price: it.default_price ?? null,
    unit_prices: it.unit_prices ?? null,
  }));

  // Always include the order's own date so a historical/past order can keep it.
  const dateSet = new Map<string, DeliveryDateOption>();
  dateSet.set(order.delivery_date, {
    date: order.delivery_date,
    label: formatDeliveryDate(order.delivery_date),
    orderingOpen: true,
  });
  for (const d of datesRaw ?? []) {
    dateSet.set(d.date, {
      date: d.date,
      label: formatDeliveryDate(d.date),
      orderingOpen: !!d.ordering_open,
    });
  }
  const deliveryDates = Array.from(dateSet.values()).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <main className="min-h-screen bg-farm-cream pb-44">
      <EditorialHero
        eyebrow={order.restaurant?.name ?? "Order"}
        title="Edit Order"
        subtitle={`${formatDeliveryDate(order.delivery_date)} · ${order.status}`}
        flower="squash-blossom"
        backHref={`/admin/orders/${date}`}
      />

      <div className="px-4 py-6 max-w-2xl mx-auto">
        <AdminOrderEditor
          orderId={order.id}
          isEventOrder={!!order.event_date}
          snapshot={{
            date: order.delivery_date,
            revision: order.last_edited_at ?? order.submitted_at ?? null,
            status: order.status,
            notes: order.freeform_notes ?? null,
            lines: Object.fromEntries((order.order_items ?? []).map((l: any) =>
              [l.id, [Number(l.quantity_requested), l.field_version ?? null]])),
          }}
          sourceDate={date}
          restaurantName={order.restaurant?.name ?? "Restaurant"}
          currentDate={order.delivery_date}
          initialNotes={order.freeform_notes ?? ""}
          initialLines={lines}
          catalog={catalog}
          deliveryDates={deliveryDates}
        />
      </div>
    </main>
  );
}
