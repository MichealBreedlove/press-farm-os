import Image from "next/image";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/api-auth";
import MorningLoader from "./MorningLoader";
import { WorkspaceGuide } from "@/components/shared/WorkspaceGuide";
import Link from "next/link";
import { activeDelay, slotTimeLabel, weeklyUpdateSendSlots } from "@/lib/weekly-update-schedule";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { RefreshButton } from "./RefreshButton";
import { WeatherWidget } from "@/components/shared/WeatherWidget";
import { loadDashboardWork, loadDashboardHarvests } from "@/lib/dashboard-operations-server";
import { dashboardDeliveryDays, dashboardMoney, type DashboardOrder } from "@/lib/dashboard-operations";
import { DashboardOperations } from "@/components/admin/DashboardOperations";
import { needsReceipt } from "@/lib/receipts";
import { loadReceiptMonth, receiptsToSend } from "@/lib/receipts-server";
import { pendingOrderDays, todayLines } from "@/lib/today";
import { harvestReminders } from "@/lib/harvest-autocomplete";
import { loadHarvestDays } from "@/lib/harvest-autocomplete-server";
import { fetchAllRows } from "@/lib/fetch-all";
import { NeedsYou } from "@/components/admin/NeedsYou";
import { formatCurrencyWhole, todayPacific, addDaysISO, FARM_TIMEZONE } from "@/lib/utils";

// Force the page to re-render on every request so the random KPI flowers
// (and live stats) refresh each time, instead of being cached.
export const dynamic = "force-dynamic";

// Curated pool of compact, watermark-friendly flowers for the 4 KPI tiles.
// Each refresh picks 4 distinct ones at random.
const KPI_FLOWER_POOL = [
  "calendula", "marigold", "marigold-2", "gem-marigold", "gem-marigold-2",
  "borage", "borage-2", "bachelor-button",
  "pansy", "pansy-2", "chive-blossom", "chive-blossom-2",
  "chive-blossom-3", "allium",
  "chamomile", "chamomile-2", "alyssum",
  "buttercup", "california-poppy",
  "squash-blossom", "squash-bud", "nasturtium-2",
];

function pickKpiFlowers(): [string, string, string, string] {
  const shuffled = [...KPI_FLOWER_POOL].sort(() => Math.random() - 0.5);
  return [shuffled[0], shuffled[1], shuffled[2], shuffled[3]];
}

export default async function AdminDashboardPage() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const admin = createAdminClient();
  const today = todayPacific();
  const currentMonth = today.slice(0, 7);
  const monthStart = `${currentMonth}-01`;
  const [y, m] = currentMonth.split("-").map(Number);
  const monthEnd = `${currentMonth}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;

  // Parallel data fetches for stats
  const [
    activeOrders,
    { count: sowingsToConfirm },
    { count: chefReplies },
    { data: nextDate },
    monthDeliveriesResult,
    monthExpensesResult,
    { data: offScheduleOrders },
    { data: weeklyUpdateSettings },
    work,
    readySoonLines,
    receiptMonth,
    harvestDays,
  ] = await Promise.all([
    // One pending farm order per distinct delivery date. Receiver handoffs
    // already sent (in_progress) remain in receiving, not the pending tile.
    fetchAllRows<DashboardOrder>((lo, hi) =>
      (admin as any).from("orders").select("id, delivery_date, restaurant_id, status, restaurant:restaurants(name)").in("status", ["submitted", "in_progress"])
        .order("delivery_date").order("id").range(lo, hi)),
    // Recurring sowings the nightly job scheduled: they reach the Planting
    // Calendar only once Micheal says "Sowed" (or drops them with "Skipped").
    admin
      .from("farm_tasks")
      .select("*", { count: "exact", head: true })
      .eq("status", "open")
      .eq("source", "recurring-item")
      .eq("type", "sow")
      .lte("due_date", addDaysISO(today, 7)),
    admin.from("inbound_messages").select("*", { count: "exact", head: true }).eq("status", "unread"),
    admin.from("delivery_dates").select("date").gte("date", today).order("date", { ascending: true }).limit(1).single(),
    fetchAllRows<{ total_value: number | string | null }>((lo, hi) => admin.from("deliveries").select("id,total_value").gte("delivery_date", monthStart).lte("delivery_date", monthEnd).order("id").range(lo, hi)),
    fetchAllRows<{ amount: number | string | null }>((lo, hi) => admin.from("farm_expenses").select("id,amount").gte("date", monthStart).lte("date", monthEnd).order("id").range(lo, hi)),
    // Off-schedule orders: any submitted order needing farm handoff whose linked
    // delivery_date has day_of_week='custom' (anything not Thu/Sat/Mon, or
    // an ad-hoc date the chef opened from the order page). Once sent to receiving
    // the order drops off the banner. Limited to 20 most recent — banner
    // shows them all but caps the query for safety.
    admin
      .from("orders")
      .select("id, delivery_date, status, restaurant:restaurants(name), delivery_dates!inner(day_of_week)")
      .eq("status", "submitted")
      .eq("delivery_dates.day_of_week", "custom")
      .order("delivery_date", { ascending: true })
      .limit(20),
    // Weekly-update reminder inputs: when was the general note last touched,
    // and is anyone on the recipient list at all.
    admin
      .from("farm_settings")
      .select("key, value, updated_at")
      .in("key", [
        "weekly_update_general_note",
        "weekly_update_recipients",
        "weekly_update_postponed_week",
        "weekly_update_send_after",
      ]),
    loadDashboardWork(admin, today),
    loadDashboardHarvests(admin, today),
    loadReceiptMonth(admin, currentMonth).catch(() => null),
    loadHarvestDays(admin),
  ]);

  // Weekly Update reminder — the chef email is scheduled for Monday afternoon or later. Remind
  // until the general note has been saved since last Monday (Pacific), so the
  // banner reappears each week and clears the moment the note is refreshed.
  // Also nag if the recipient list is empty (the send would be skipped).
  const wuNoteRow = (weeklyUpdateSettings ?? []).find(
    (r: any) => r.key === "weekly_update_general_note",
  );
  const wuRecipientCount = (
    ((weeklyUpdateSettings ?? []).find((r: any) => r.key === "weekly_update_recipients")
      ?.value as string | null) ?? ""
  )
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean).length;
  const todayDow = new Date(today + "T12:00:00Z").getUTCDay();
  const nextMondayISO = addDaysISO(today, (1 - todayDow + 7) % 7);
  const lastMondayISO = addDaysISO(nextMondayISO, -7);
  const noteUpdatedPacific = wuNoteRow?.updated_at
    ? new Date(wuNoteRow.updated_at as string).toLocaleDateString("en-CA", {
        timeZone: FARM_TIMEZONE,
      })
    : null;
  const weeklyUpdateNoteStale = !(noteUpdatedPacific && noteUpdatedPacific > lastMondayISO);
  const weeklyUpdatePostponed =
    (weeklyUpdateSettings ?? []).find((r: any) => r.key === "weekly_update_postponed_week")?.value ===
    nextMondayISO;
  const weeklyUpdateDelay = activeDelay(
    (weeklyUpdateSettings ?? []).find((r: any) => r.key === "weekly_update_send_after")?.value as
      | string
      | null,
    nextMondayISO,
  );
  const weeklyUpdateStart = weeklyUpdateDelay ?? weeklyUpdateSendSlots(nextMondayISO)[0]!;
  const showWeeklyUpdateReminder = weeklyUpdateNoteStale || wuRecipientCount === 0;
  const nextMondayLabel = new Date(nextMondayISO + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  const nextDeliveryDate = nextDate?.date;
  const nextDeliveryLabel = nextDeliveryDate
    ? new Date(nextDeliveryDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : null;

  const monthRevenue = dashboardMoney(monthDeliveriesResult.data.map((d) => ({ amount: d.total_value })));
  const monthExpenseTotal = dashboardMoney(monthExpensesResult.data);
  const receiptsAttached = receiptMonth ? receiptMonth.expenses.filter((e) => e.receipt_path).length : 0;
  const receiptsGoing = receiptMonth ? receiptsToSend(receiptMonth).length : 0;
  const receiptsMissing = receiptMonth ? receiptMonth.expenses.filter((e) => needsReceipt(e) && e.receipt_send !== false).length : 0;

  const orderCountError = Boolean(activeOrders.error);
  const pendingOrders = pendingOrderDays(orderCountError ? [] : activeOrders.data, today);
  const deliveryDays = orderCountError ? null : dashboardDeliveryDays(activeOrders.data);
  const pendingTotal = pendingOrders.today + pendingOrders.overdue + pendingOrders.upcoming;
  // "Needs you": only lines with something to do (src/lib/today.ts, tested).
  const needsYou = todayLines({
    today,
    pendingOrders,
    nextDeliveryDate: nextDate?.date ?? null,
    sowingsToConfirm: sowingsToConfirm ?? 0,
    readySoon: readySoonLines?.filter((row) => !row.planned).length ?? 0,
    chefReplies: chefReplies ?? 0,
    receipts: { going: receiptsGoing, missing: receiptsMissing, sent: Boolean(receiptMonth?.sent) },
    harvestReminders: harvestReminders(harvestDays ?? []),
  });

  const monthName = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long" });
  const todayDate = new Date(today + "T12:00:00");
  const dayOfWeek = todayDate.toLocaleDateString("en-US", { weekday: "long" });
  const monthDay = todayDate.toLocaleDateString("en-US", { month: "long", day: "numeric" });

  // Editorial subtitle that summarizes the day at a glance
  const subtitleParts: string[] = [];
  if (nextDeliveryLabel) subtitleParts.push(`Next delivery ${nextDeliveryLabel}`);
  if (orderCountError) subtitleParts.push("Order counts unavailable");
  else if (pendingTotal > 0) subtitleParts.push(`${pendingTotal} order${pendingTotal === 1 ? "" : "s"} awaiting farm handoff`);
  if (work === null || readySoonLines === null || receiptMonth === null) subtitleParts.push("Some dashboard data unavailable");
  else if (work.due.length) subtitleParts.push(`${work.due.length} farm tasks due`);
  if (subtitleParts.length === 0) subtitleParts.push("Check today’s farm work below");

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Today</h1>
      </header>

      {/* HERO — magazine-cover moment with weather */}
      <section className="px-5 pt-8 pb-6 bg-farm-cream/60 border-b border-pf-master-gold/20">
        <div className="flex items-start gap-4 max-w-3xl mx-auto">
          <div className="flex-1 min-w-0">
            <p
              className="text-[11px] tracking-[0.22em] uppercase text-pf-gold-700 font-medium mb-2"
              style={{ fontFamily: "'Bank Gothic LT', 'BankGothic Lt BT', 'Bank Gothic', sans-serif" }}
            >
              {dayOfWeek} · {monthDay}
            </p>
            <h2 className="font-display text-3xl sm:text-4xl text-farm-dark leading-tight">
              Today at the Farm
            </h2>
            <p className="text-sm text-farm-muted mt-3 leading-relaxed max-w-md">
              {subtitleParts.join(" · ")}
            </p>
          </div>
          <div className="flex-shrink-0">
            <WeatherWidget />
          </div>
        </div>
        {/* Gold dot rule */}
        <div className="max-w-3xl mx-auto mt-6 flex items-center gap-2">
          <div className="flex-1 h-px bg-pf-master-gold/30" />
          <div className="w-1.5 h-1.5 rounded-full bg-pf-master-gold" />
          <div className="flex-1 h-px bg-pf-master-gold/30" />
        </div>
      </section>

      <div className="px-4 py-6 space-y-8 max-w-3xl mx-auto">

        <Suspense key={today} fallback={<div><p role="status" className="mb-2 text-sm text-farm-muted">Checking weather, kitchen needs and field space…</p>
          {!!needsYou.length && <NeedsYou lines={needsYou} />}</div>}>
          <MorningLoader db={admin} input={{today, lines:needsYou, due:work?.due??null, upcoming:work?.upcoming??[],
            days:deliveryDays, unchecked:harvestDays?.find(d=>d.date===today)?.unchecked??null,
            incomplete:readySoonLines===null || receiptMonth===null || harvestDays===null || chefReplies==null || sowingsToConfirm==null}}/>
        </Suspense>

        {/* AT A GLANCE — KPI tiles */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <p className="section-eyebrow with-flower text-farm-muted">{monthName} at a glance</p>
            <RefreshButton />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(() => {
              const [revFlower, expFlower, pendFlower, labFlower] = pickKpiFlowers();
              return (
                <>
                  <Link href={`/admin/deliveries?month=${currentMonth}`} className="card-interactive p-4 relative overflow-hidden">
                    <Image width={96} height={96} src={`/assets/pressfarm/flowers/${revFlower}.png`} alt="" aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 w-24 h-24 opacity-25 pointer-events-none" />
                    <p className="text-xs text-farm-muted relative">{monthName} Revenue</p>
                    <p className="text-2xl font-bold text-farm-green mt-1 relative">{monthDeliveriesResult.error ? "—" : formatCurrencyWhole(monthRevenue)}</p>
                    <p className="text-[10px] text-farm-muted mt-1 relative">{monthDeliveriesResult.error ? "Delivery totals unavailable" : `${monthDeliveriesResult.data.length} deliveries`}</p>
                  </Link>
                  <Link href={`/admin/expenses?month=${currentMonth}`} className="card-interactive p-4 relative overflow-hidden">
                    <Image width={96} height={96} src={`/assets/pressfarm/flowers/${expFlower}.png`} alt="" aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 w-24 h-24 opacity-25 pointer-events-none" />
                    <p className="text-xs text-farm-muted relative">{monthName} Expenses</p>
                    <p className="text-2xl font-bold text-pf-master-orange mt-1 relative">{monthExpensesResult.error ? "—" : formatCurrencyWhole(monthExpenseTotal)}</p>
                    <p className="text-[10px] text-farm-muted mt-1 relative">{monthExpensesResult.error ? "Expense totals unavailable" : `${monthExpensesResult.data.length} entries`}</p>
                  </Link>
                  <Link href="/admin/orders?view=pending" className="card-interactive p-4 relative overflow-hidden">
                    <Image width={96} height={96} src={`/assets/pressfarm/flowers/${pendFlower}.png`} alt="" aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 w-24 h-24 opacity-25 pointer-events-none" />
                    <p className="text-xs text-farm-muted relative">Pending Orders</p>
                    <p className="text-2xl font-bold text-farm-green mt-1 relative">{orderCountError ? "—" : pendingTotal}</p>
                    <p className="text-[10px] text-farm-muted mt-1 relative">one per delivery date</p>
                  </Link>
                  <Link href={`/admin/expenses/receipts?month=${currentMonth}`} className="card-interactive p-4 relative overflow-hidden">
                    <Image width={96} height={96} src={`/assets/pressfarm/flowers/${labFlower}.png`} alt="" aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 w-24 h-24 opacity-25 pointer-events-none" />
                    <p className="text-xs text-farm-muted relative">{monthName} Receipts</p>
                    <p className="text-2xl font-bold text-pf-master-violet mt-1 relative">{receiptMonth ? receiptsAttached : "—"}</p>
                    <p className="text-[10px] text-farm-muted mt-1 relative">
                      {!receiptMonth ? "Receipt totals unavailable" : receiptMonth.sent ? "sent to purchasing" : `attached · ${receiptsGoing} going to purchasing`}
                    </p>
                  </Link>
                </>
              );
            })()}
          </div>
        </section>

        {orderCountError && <p role="alert" className="text-sm text-amber-800">Some order counts could not load. <Link className="underline" href="/admin/orders?view=pending">Check pending orders.</Link></p>}
        {(orderCountError || readySoonLines === null || receiptMonth === null || harvestDays === null) && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Some reminder data could not load. Refresh before relying on this list.</p>}
        <WorkspaceGuide kind="manager" />

        {/* Off-schedule orders banner — flagged when a chef ordered for
            a date outside the standard Thu/Sat/Mon schedule. Drops off
            once the order is fulfilled (the query excludes fulfilled). */}
        {offScheduleOrders && offScheduleOrders.length > 0 && (
          <section className="bg-red-50 border-2 border-red-300 rounded-2xl px-5 py-4 shadow-sm">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="text-2xl leading-none flex-shrink-0">⚠️</span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-red-800">
                  Off-schedule delivery dates
                </p>
                <p className="text-sm text-red-900 mt-1 leading-snug">
                  Chef submissions for delivery outside the normal Thu / Sat / Mon schedule.
                </p>
                <ul className="mt-3 space-y-1">
                  {offScheduleOrders.map((o: any) => {
                    const formatted = new Date(o.delivery_date + "T12:00:00").toLocaleDateString("en-US", {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    });
                    return (
                      <li key={o.id}>
                        <a
                          href={`/admin/orders/${o.delivery_date}`}
                          className="inline-flex items-center gap-2 text-sm text-red-900 hover:underline"
                        >
                          <span className="font-semibold">{formatted}</span>
                          <span className="text-red-800/80">·</span>
                          <span>{(o.restaurant as any)?.name ?? "Restaurant"}</span>
                          <span className="text-[10px] tracking-wider uppercase text-red-800/70 px-1.5 py-0.5 rounded bg-red-100">
                            {o.status}
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </section>
        )}

        {/* Weekly Update reminder — nags until the note has been refreshed
            since last Monday (or recipients are still empty), then clears
            until the following week. */}
        {showWeeklyUpdateReminder && (
          <section className="bg-amber-50 border-2 border-amber-300 rounded-2xl px-5 py-4 shadow-sm">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className="text-2xl leading-none flex-shrink-0">📝</span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
                  Weekly Update · {weeklyUpdatePostponed
                    ? `skipped ${nextMondayLabel}`
                    : `${nextMondayLabel} · ${slotTimeLabel(weeklyUpdateStart)} Pacific or later`}
                </p>
                <p className="text-sm text-amber-800 mt-1 leading-snug">
                  {weeklyUpdatePostponed
                    ? "This week's automatic send is skipped. Send it from the Weekly Update page whenever you're ready."
                    : wuRecipientCount === 0
                    ? "No recipients are selected — the Monday send will be skipped. Pick who gets it and write this week's note."
                    : "Update the farm note before the scheduled hour. The email can go out any time during that hour."}
                </p>
                <Link
                  href="/admin/weekly-update"
                  className="inline-flex items-center gap-1.5 mt-3 text-sm font-semibold text-amber-800 hover:underline"
                >
                  Update it now
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </div>
            </div>
          </section>
        )}

        <DashboardOperations today={today} work={work} days={deliveryDays} harvests={readySoonLines} />

        <Link href="/admin/operations" prefetch={false} className="card-interactive flex min-h-[52px] items-center justify-between gap-3 p-4">
          <span><strong className="block text-farm-green-dark">Farm operations</strong>
            <span className="text-sm text-stone-600">Assign crew tasks, check stock and weather, find crops and review costs</span>
          </span>
          <span aria-hidden="true" className="text-xl text-farm-green">→</span>
        </Link>
        <Link href="/admin/planning" prefetch={false} className="card-interactive flex min-h-[52px] items-center justify-between gap-3 p-4">
          <span><strong className="block text-farm-green-dark">Farm planning</strong>
            <span className="text-sm text-stone-600">Compare kitchen demand, harvest windows, sow dates and farm value</span>
          </span>
          <span aria-hidden="true" className="text-xl text-farm-green">→</span>
        </Link>

        {/* Footer signature */}
        <footer className="pt-8 text-center">
          <div className="flex items-center justify-center gap-2 max-w-xs mx-auto">
            <div className="flex-1 h-px bg-pf-master-gold/30" />
            <div className="w-1.5 h-1.5 rounded-full bg-pf-master-gold" />
            <div className="flex-1 h-px bg-pf-master-gold/30" />
          </div>
          <p
            className="text-[10px] tracking-[0.28em] uppercase text-farm-muted/70 mt-3"
            style={{ fontFamily: "'Bank Gothic LT', 'BankGothic Lt BT', 'Bank Gothic', sans-serif" }}
          >
            Press Farm · Yountville · Est. 2024
          </p>
        </footer>
      </div>
    </main>
  );
}
