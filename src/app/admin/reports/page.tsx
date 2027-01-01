import { reportRows } from "@/lib/reports/complete";
import { AdminSections } from "@/components/admin/AdminSections";
import { filters, sectionFor, type SectionProps } from "@/lib/admin-workspaces";
import IncomeView from "@/app/admin/reports/income/View";
import YoyView from "@/app/admin/reports/yoy/View";
import ExecutiveView from "@/app/admin/reports/executive/View";
import WeeklyView from "@/app/admin/reports/weekly/View";
import PerformanceView from "@/app/admin/reports/performance/View";
import OperationsView from "@/app/admin/reports/operations/View";
import CropsView from "@/app/admin/reports/crops/View";
import ItemsView from "@/app/admin/reports/items/View";
import ProductionValueView from "@/app/admin/reports/production-value/View";
import MeetingView from "@/app/admin/meeting/View";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import ReportsDashboard from "./ReportsClient";
import { PrintButton } from "@/components/shared/PrintButton";
import { rollupByMonth } from "@/lib/reports/aggregate";
import { todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Render only the selected view. Each keeps its own access check and data reads.
export default async function ReportsPage({ searchParams }: SectionProps) {
  const query = await searchParams;
  const { view } = sectionFor("reports", query);
  const params = filters(query);

  function content() {
    switch (view.id) {
      case "income": return <IncomeView searchParams={params} />;
      case "yoy": return <YoyView />;
      case "executive": return <ExecutiveView />;
      case "weekly": return <WeeklyView searchParams={params} />;
      case "performance": return <PerformanceView searchParams={params} />;
      case "operations": return <OperationsView searchParams={params} />;
      case "crops": return <CropsView searchParams={params} />;
      case "items": return <ItemsView searchParams={params} />;
      case "production-value": return <ProductionValueView />;
      case "meeting": return <MeetingView />;
      default: return <Summary />;
    }
  }

  return <>
    <header className="page-header print-hide print:hidden">
      <h1 className="page-title">Reports</h1>
    </header>
    <AdminSections name="reports" active={view.id} query={query} />
    {content()}
  </>;
}

async function Summary() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const admin = createAdminClient();
  const today = todayPacific();
  const currentMonth = today.slice(0, 7);

  // Fetch historical delivery + expense totals (all pages) and the
  // per-item revenue rollup (pre-aggregated in SQL by report_item_measures —
  // see migration 139 — so we transfer ~hundreds of item rows, not the full
  // delivery_items history).
  const [{ data: deliveries }, { data: expenses }, { data: topItemRows }] = await Promise.all([
    reportRows((lo, hi) => admin.from("deliveries")
      .select("delivery_date, total_value, restaurant_id, status, restaurants(name)")
      .order("delivery_date").order("id").range(lo, hi)),

    reportRows((lo, hi) => admin.from("farm_expenses")
      .select("date, amount, category")
      .order("date").order("id").range(lo, hi)),

    reportRows<any>((lo, hi) => (admin as any).from("report_item_measures").select("*")
        .order("total_revenue", { ascending: false }).order("item_id").order("unit_type").order("size_label").range(lo, hi)),
  ]);

  // Aggregate monthly data (all time) — shared rollup in lib/reports/aggregate.
  const monthMap = rollupByMonth(
    deliveries ?? [],
    expenses ?? [],
    (d) => (d.restaurants as any)?.name ?? "Unknown",
  );

  const allMonthlyData = Object.values(monthMap)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => {
      const [y, mo] = m.month.split("-").map(Number);
      const label = new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      return { ...m, label, net_value: m.total_value - m.total_expenses };
    });

  // Year-over-year annual summaries
  const yearMap: Record<string, { revenue: number; expenses: number }> = {};
  for (const m of allMonthlyData) {
    const y = m.month.slice(0, 4);
    if (!yearMap[y]) yearMap[y] = { revenue: 0, expenses: 0 };
    yearMap[y].revenue += m.total_value;
    yearMap[y].expenses += m.total_expenses;
  }
  const annualData = Object.entries(yearMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, v]) => ({ year, ...v, net: v.revenue - v.expenses }));

  // Current month — fall back to most recent month with data
  const latestMonth = Object.keys(monthMap).sort().at(-1) ?? currentMonth;
  const displayMonth = monthMap[currentMonth] ? currentMonth : latestMonth;
  const currentData = monthMap[displayMonth] ?? { total_value: 0, total_expenses: 0, net_value: 0, by_restaurant: {} };

  // YTD for the display year
  const ytdYear = displayMonth.slice(0, 4);
  const ytdValue = allMonthlyData.filter(m => m.month.startsWith(ytdYear)).reduce((s, m) => s + m.total_value, 0);
  const ytdExpenses = allMonthlyData.filter(m => m.month.startsWith(ytdYear)).reduce((s, m) => s + m.total_expenses, 0);

  // Top items (all time) — already grouped + ordered by SQL (migration 139).
  const topItems = topItemRows.slice(0, 15).map((r: any) => ({
    item_id: JSON.stringify([r.item_id, r.unit_type, r.size_label]),
    name: [r.name, r.size_label].filter(Boolean).join(" · "),
    category: r.category,
    unit: r.unit_type,
    total_value: Number(r.total_revenue ?? 0),
    total_qty: Number(r.total_qty ?? 0),
  }));

  // Expense breakdown for display month
  const monthExpenseBreakdown: Record<string, number> = {};
  for (const e of expenses ?? []) {
    if (!e.date.startsWith(displayMonth)) continue;
    monthExpenseBreakdown[e.category] = (monthExpenseBreakdown[e.category] ?? 0) + e.amount;
  }

  // Revenue forecast: 3-month trailing average projected forward 3 months
  const sortedMonths = allMonthlyData.filter(m => m.total_value > 0);
  const last3 = sortedMonths.slice(-3);
  const avgMonthlyRevenue = last3.length > 0 ? last3.reduce((s, m) => s + m.total_value, 0) / last3.length : 0;
  const avgMonthlyExpenses = last3.length > 0 ? last3.reduce((s, m) => s + m.total_expenses, 0) / last3.length : 0;

  // Generate next 3 months
  const forecastMonths: { month: string; label: string; revenue: number; expenses: number }[] = [];
  if (last3.length > 0) {
    const lastM = sortedMonths[sortedMonths.length - 1].month;
    const [ly, lm] = lastM.split("-").map(Number);
    for (let i = 1; i <= 3; i++) {
      const fm = lm + i > 12 ? lm + i - 12 : lm + i;
      const fy = lm + i > 12 ? ly + 1 : ly;
      const mStr = `${fy}-${String(fm).padStart(2, "0")}`;
      const label = new Date(fy, fm - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      forecastMonths.push({ month: mStr, label, revenue: avgMonthlyRevenue, expenses: avgMonthlyExpenses });
    }
  }

  return (
    <main className="pb-24">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 pt-3">
        <h2 className="font-display text-xl text-farm-dark">Financial summary</h2>
        <PrintButton />
      </div>
      <ReportsDashboard
        currentMonth={displayMonth}
        currentData={{
          total_value: currentData.total_value,
          total_expenses: currentData.total_expenses,
          net_value: currentData.total_value - currentData.total_expenses,
          by_restaurant: currentData.by_restaurant ?? {},
        }}
        ytdValue={ytdValue}
        ytdExpenses={ytdExpenses}
        monthlyData={allMonthlyData}
        annualData={annualData}
        topItems={topItems}
        expenseBreakdown={monthExpenseBreakdown}
        forecast={forecastMonths}
      />
    </main>
  );
}
