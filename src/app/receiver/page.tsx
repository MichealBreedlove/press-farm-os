import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { loadTaskBoard } from "@/lib/tasks/board";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { SignOutButton } from "@/components/shared/SignOutButton";
import { PwaInstallPrompt } from "@/components/shared/PwaInstallPrompt";
import { formatDeliveryDate, formatDateTimePacific, todayPacific, addDaysISO } from "@/lib/utils";
import { ReceiverClient } from "./ReceiverClient";

export const dynamic = "force-dynamic";

interface Props {
  searchParams: Promise<{ date?: string }>;
}

/**
 * /receiver — Receiver-side dashboard.
 *
 * Shows today's deliveries (or any selected date) grouped by restaurant.
 * For each ordered line item, computes its state:
 *   - READY  : ordered + delivered same qty
 *   - SHORT  : ordered + delivered less
 *   - PENDING: ordered + nothing delivered yet (delivery hasn't been logged)
 *   - EXTRA  : delivered but never ordered
 *
 * Event set-asides are flagged separately so the receiver can hold them for
 * special-occasion use. A line only counts as "for events" when the item is
 * event-flagged AND withheld from the regular menu — items shown in both
 * menus (the order form lists them in each) are ordinary order lines.
 */
export default async function ReceiverPage({ searchParams }: Props) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Verify role
  const { data: profile } = await (supabase as any)
    .from("profiles").select("role, full_name").eq("id", user.id).single();
  if (!profile) redirect("/login");
  if (profile.role !== "receiver" && profile.role !== "admin") {
    // Chefs land back on their order portal; admins still get to peek.
    redirect("/order");
  }

  const { date: dateParam } = await searchParams;
  const today = todayPacific();
  const selected = (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) ? dateParam : today;

  // Use admin client for the data join — receivers have RLS read access but
  // it's simpler to assemble cross-restaurant data through the admin client.
  const admin = createAdminClient();

  // Recent + upcoming dates for the picker (last 7 days + next 7 days)
  const { data: recentDates } = await (admin as any)
    .from("delivery_dates")
    .select("date, day_of_week, ordering_open")
    .gte("date", addDaysISO(todayPacific(), -7))
    .lte("date", addDaysISO(todayPacific(), 7))
    .order("date", { ascending: true });

  // Restaurants (excluding the legacy Events row — events are now a tag on items)
  const { data: restaurants, error:restaurantError } = await (admin as any)
    .from("restaurants")
    .select("id, name")
    .not("name", "ilike", "%event%")
    .order("name");

  const restaurantList: { id: string; name: string }[] = restaurants ?? [];

  // Orders for selected date — need the order_items joined with availability_items → items.
  // Pull unit_type/size_label/color_key/variety_key so the dashboard can render
  // separate rows when a chef ordered multiple sizes/colors/varieties of the same item.
  const { data: orders, error:orderError } = await (admin as any)
    .from("orders")
    .select(`
      id, restaurant_id, delivery_date, status, freeform_notes, event_date,
      order_items (
        id, quantity_requested, quantity_fulfilled, is_shorted, shortage_reason, picked_at, replacement_label, replacement_quantity, replacement_unit,
        unit_type, size_label, color_key, variety_key, received_at,
        availability_item_id,
        availability_items (
          id, item_id,
          items ( id, name, category, unit_type, image_url, is_event_item, show_in_regular_menu )
        )
      )
    `)
    .eq("delivery_date", selected);

  // Deliveries + delivery_items for the same date
  const { data: deliveries, error:deliveryError } = await (admin as any)
    .from("deliveries")
    .select(`
      id, restaurant_id, delivery_date, status, total_value, closed_at, closed_by_name,
      delivery_items (
        id, item_id, quantity, unit, unit_price, line_total, received_at, size_label, is_bonus,
        items ( id, name, category, unit_type, image_url, is_event_item, show_in_regular_menu )
      )
    `)
    .eq("delivery_date", selected);

  if (restaurantError || orderError || deliveryError || !restaurants || !orders || !deliveries) {
    return <main className="p-5"><p role="alert">Could not load the complete receiving list. Refresh before checking or signing.</p>
      <a className="inline-flex items-center min-h-11 underline" href={"/receiver?date="+selected}>Try again</a></main>;
  }

  // Most recent notify event for this date — drives the "last notified at"
  // caption under the editorial hero so receivers know whether the data
  // they're seeing is post-finish or still in-progress.
  const { data: lastNotifyRaw } = await (admin as any)
    .from("receiver_notify_log")
    .select("sent_at")
    .gt("succeeded_count", 0)
    .eq("delivery_date", selected)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastNotifiedAt = (lastNotifyRaw as { sent_at: string } | null)?.sent_at ?? null;

  // Tasks due by today — the count on the "Farm tasks" link.
  const openTaskCount = (await loadTaskBoard(admin, today, { hideMicrogreens: true })).todo.length;

  return (
    <main id="main" className="min-h-screen pb-24 bg-farm-cream">
      <PwaInstallPrompt />
      <header className="page-header">
        <h1 className="page-title">Receiving</h1>
        <p className="text-xs text-white/60">{profile.full_name ?? "Receiver"}</p>
      </header>

      <EditorialHero
        eyebrow="Today's Receiving"
        title={formatDeliveryDate(selected)}
        subtitle="What's coming in across all restaurants"
        flower="green-leaf"
      />

      <div className="px-4 py-6 max-w-3xl mx-auto">
        {/* "Last notified" timestamp — tells the receiver whether the
            current dashboard reflects the post-pick state (admin hit
            Finish & Send) or is still mid-pick. */}
        {lastNotifiedAt && (
          <p className="text-[11px] tracking-[0.18em] uppercase text-farm-muted text-center mb-4">
            Notified {formatDateTimePacific(lastNotifiedAt)}
          </p>
        )}

        <div className="mb-4"><WorkspaceGuide kind="receiver" /></div>
        <ReceiverClient
          selectedDate={selected}
          dates={(recentDates ?? []).map((d: any) => ({
            date: d.date,
            day: d.day_of_week,
            isToday: d.date === today,
            isPast: d.date < today,
          }))}
          restaurants={restaurantList}
          orders={orders ?? []}
          deliveries={deliveries ?? []}
        />

        {/* Archive shortcut — older deliveries beyond the 7-day picker */}
        <div className="mt-8">
          <a
            href="/receiver/archive"
            className="block w-full min-h-[48px] rounded-xl border border-farm-dark/10 bg-white text-sm font-medium text-farm-dark/85 hover:border-farm-green hover:text-farm-green transition-colors flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4" />
            </svg>
            View Past Deliveries
          </a>
        </div>

        {/* Sign out — same card pattern used on /admin/settings */}
        {/* Farm task list — English + Spanish, so the receiver can translate
            for the farm hands. The receiver can add, change and finish tasks. */}
        <Link
          href="/receiver/tasks"
          className="card-interactive mt-6 flex items-center justify-between gap-3 px-4 py-4"
        >
          <span>
            <span className="block text-sm font-semibold text-farm-dark">Farm tasks</span>
            <span className="block text-xs text-farm-muted mt-0.5">
              {openTaskCount > 0
                ? `${openTaskCount} to do now · English and Spanish`
                : "Add, change or finish tasks · English and Spanish"}
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-farm-muted flex-shrink-0" aria-hidden="true" />
        </Link>

        <div className="mt-6">
          <p className="section-eyebrow text-farm-muted mb-2">Account</p>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
