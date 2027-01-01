import { requireAdmin } from "@/lib/api-auth";
import { aggregateItemPerformance } from "@/lib/reports/item-performance";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { PrintButton } from "@/components/shared/PrintButton";
import { formatCurrency } from "@/lib/utils";

function formatDate(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", {
    month: "short", day: "numeric",
  });
}

/**
 * /admin/reports/items — Item Performance report
 *
 * Shows: top revenue items, top quantity items, dead stock (no recent deliveries),
 * and consistent items (delivered every cycle).
 */
export default async function ItemPerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const { window: requestedWindow } = await searchParams;
  const windowParam = requestedWindow === "year" || requestedWindow === "quarter" ? requestedWindow : "month";
  const days = windowParam === "year" ? 365 : windowParam === "quarter" ? 90 : 30;
  const windowLabel = days === 365 ? "Past Year" : days === 90 ? "Past Quarter" : "Past 30 Days";

  const today = todayPacific();
  const cutoffStr = addDaysISO(today, 1 - days);

  const admin = createAdminClient();

  // Fetch delivery items with details — paginated, because the past-year
  // window is 2,000+ rows and Supabase silently caps an un-ranged select at
  // 1,000 (items missing from the truncated set were flagged "dead stock").
  // The catalog read for dead stock is independent, so it runs alongside.
  const [{ data: deliveryItems, error: deliveryError }, { data: allItems, error: catalogError }] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("delivery_items")
        .select(`
          delivery_id, quantity, unit, size_label, unit_price, line_total,
          items ( id, name, unit_type, is_archived ),
          deliveries!inner ( delivery_date )
        `)
        .gte("deliveries.delivery_date", cutoffStr)
        .lte("deliveries.delivery_date", today)
        .order("id")
        .range(from, to),
    ),
    fetchAllRows((lo, hi) => admin.from("items").select("id, name, category").eq("is_archived", false).order("id").range(lo, hi)),
  ]);

  // A partial page of lines would understate quantity, value and frequency.
  if (deliveryError || catalogError) throw new Error("Could not load all delivery items. Please reload the report.");
  const allStats = aggregateItemPerformance(deliveryItems);
  const topRevenue = [...allStats].sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 10);
  const mostFrequent = [...allStats].sort((a, b) => b.deliveryCount - a.deliveryCount).slice(0, 10);

  // Dead stock: items in catalog but NOT in deliveries this window
  const deliveredIds = new Set(allStats.map((s) => s.itemId));
  const deadStock = (allItems ?? []).filter((i: any) => !deliveredIds.has(i.id));

  const totalRevenue = allStats.reduce((s, x) => s + x.totalRevenue, 0);
  const deliveryCount = new Set(deliveryItems.filter(line => line.items && !line.items.is_archived)
    .map(line => line.delivery_id)).size;

  return (
    <main className="pb-24">
      <header className="mx-auto max-w-5xl px-4 pt-3 text-farm-dark">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <h2 className="font-display text-xl">Item Performance</h2>
            <p className="text-xs text-stone-600">{windowLabel}</p>
          </div>
          <div className="ml-auto"><PrintButton /></div>
        </div>
      </header>

      <div className="px-4 py-5 space-y-6">
        {/* Window selector */}
        <div className="flex bg-farm-cream/60 rounded-xl p-1">
          {[
            { key: "month", label: "30 Days" },
            { key: "quarter", label: "Quarter" },
            { key: "year", label: "Year" },
          ].map((opt) => (
            <Link
              key={opt.key}
              href={`/admin/reports?section=items&window=${opt.key}`}
              className={`flex-1 text-center min-h-[40px] flex items-center justify-center text-sm font-medium rounded-lg transition-colors ${
                windowParam === opt.key
                  ? "bg-white text-farm-dark shadow-sm"
                  : "text-farm-muted hover:text-farm-dark/80"
              }`}
            >
              {opt.label}
            </Link>
          ))}
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="card p-3 text-center">
            <p className="text-xl font-bold text-farm-green">{deliveredIds.size}</p>
            <p className="text-[10px] text-farm-muted mt-0.5">Active Items</p>
          </div>
          <div className="card p-3 text-center">
            <p className="text-xl font-bold text-farm-dark">{deliveryCount}</p>
            <p className="text-[10px] text-farm-muted mt-0.5">Deliveries</p>
          </div>
          <div className="card col-span-2 p-3 text-center sm:col-span-1">
            <p className="text-xl font-bold text-farm-dark">{formatCurrency(totalRevenue)}</p>
            <p className="text-[10px] text-farm-muted mt-0.5">Revenue</p>
          </div>
        </div>

        {/* Top Revenue */}
        <section>
          <p className="section-eyebrow with-flower text-farm-muted mb-3">
            Top Revenue
          </p>
          <div className="card overflow-hidden">
            {topRevenue.length === 0 ? (
              <p className="text-sm text-farm-muted text-center py-6">No deliveries in this window</p>
            ) : (
              topRevenue.map((s, i) => (
                <Link
                  key={JSON.stringify([s.itemId, s.unit, s.itemName])}
                  href={`/admin/items/${s.itemId}`}
                  className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0"
                >
                  <span className="text-xs font-bold text-farm-muted w-5">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-farm-dark truncate">{s.itemName}</p>
                    <p className="text-xs text-farm-muted">
                      {s.deliveryCount} {s.deliveryCount === 1 ? "delivery" : "deliveries"} · last {formatDate(s.lastDeliveryDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-farm-green">{formatCurrency(s.totalRevenue)}</p>
                    <p className="text-[10px] text-farm-muted">{s.totalQuantity.toLocaleString("en-US", { maximumFractionDigits: 2 })} {s.unit}</p>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>

        {/* Most Frequent */}
        <section>
          <p className="section-eyebrow with-flower text-farm-muted mb-3">
            Most Frequent (Reliable Sellers)
          </p>
          <div className="card overflow-hidden">
            {mostFrequent.slice(0, 8).map((s, i) => (
              <Link
                key={JSON.stringify([s.itemId, s.unit, s.itemName])}
                href={`/admin/items/${s.itemId}`}
                className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0"
              >
                <span className="text-xs font-bold text-farm-muted w-5">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-farm-dark truncate">{s.itemName}</p>
                  <p className="text-xs text-farm-muted">
                    avg {s.averagePerDelivery.toLocaleString("en-US", { maximumFractionDigits: 2 })} {s.unit} per delivery
                  </p>
                </div>
                <span className="text-sm font-semibold text-farm-green">{s.deliveryCount}×</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Dead Stock */}
        {deadStock.length > 0 && (
          <section>
            <p className="section-eyebrow with-flower text-farm-muted mb-3">
              Dead Stock — In Catalog but No Deliveries
            </p>
            <div className="card p-4">
              <p className="text-xs text-farm-muted mb-2">
                {deadStock.length} active items haven&apos;t shipped in {windowLabel.toLowerCase()}.
                Consider archiving or re-promoting.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {deadStock.slice(0, 30).map((item: any) => (
                  <Link
                    key={item.id}
                    href={`/admin/items/${item.id}`}
                    className="text-xs bg-farm-cream/60 hover:bg-gray-200 text-farm-muted/90 px-2 py-1 rounded-md transition-colors min-h-0"
                  >
                    {item.name}
                  </Link>
                ))}
                {deadStock.length > 30 && (
                  <span className="text-xs text-farm-muted px-2 py-1">
                    + {deadStock.length - 30} more
                  </span>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
