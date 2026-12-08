import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { fetchAllRows } from "@/lib/fetch-all";
import { catalogReview } from "@/lib/catalog-review";
import { todayPacific } from "@/lib/utils";
import { CatalogReviewClient } from "./CatalogReviewClient";

export const dynamic = "force-dynamic";

/**
 * Catalog review — active items that were never delivered, for Micheal to
 * tick what to archive. Archiving is reversible (the catalog list can show
 * archived items and bring one back). Admin only (the admin layout gates it).
 */
export default async function CatalogReviewPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const today = todayPacific();

  const [itemsRes, deliveredRes, orderedRes, offeredRes, plantedRes, cropsRes] = await Promise.all([
    admin.from("items").select("id, name, category, parent_item_id, recurring_sow_active").eq("is_archived", false),
    fetchAllRows<{ item_id: string | null }>((from, to) =>
      admin.from("delivery_items").select("item_id").order("id").range(from, to),
    ),
    fetchAllRows<{ availability_items: { item_id: string; delivery_date: string } | null }>((from, to) =>
      admin.from("order_items").select("availability_items!inner(item_id, delivery_date)").order("id").range(from, to),
    ),
    fetchAllRows<{ item_id: string }>((from, to) =>
      admin
        .from("availability_items")
        .select("item_id")
        .gte("delivery_date", today)
        .in("status", ["available", "limited"])
        .order("id")
        .range(from, to),
    ),
    admin.from("plantings").select("item_id").neq("status", "cancelled").not("item_id", "is", null),
    admin.from("microgreen_crops").select("item_id").eq("is_active", true).not("item_id", "is", null),
  ]);

  const lastOrdered = new Map<string, string>();
  for (const row of orderedRes.data) {
    const a = row.availability_items;
    if (a && (lastOrdered.get(a.item_id) ?? "") < a.delivery_date) lastOrdered.set(a.item_id, a.delivery_date);
  }
  const ids = (rows: { item_id: string | null }[] | null) => new Set((rows ?? []).flatMap((r) => (r.item_id ? [r.item_id] : [])));

  const items = itemsRes.data ?? [];
  // A failed read must not make used items look unused: say so and list nothing.
  const failed = Boolean(itemsRes.error || deliveredRes.error || orderedRes.error || offeredRes.error || plantedRes.error || cropsRes.error);
  const rows = failed
    ? []
    : catalogReview(items, {
        delivered: ids(deliveredRes.data),
        lastOrdered,
        offered: ids(offeredRes.data),
        planted: ids(plantedRes.data),
        microgreen: ids(cropsRes.data),
      });

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Catalog review</h1>
      </header>
      <EditorialHero
        eyebrow="Catalog"
        title="Never delivered"
        subtitle={failed ? "Could not be loaded" : `${rows.length} of ${items.length} active items have never been delivered`}
        flower="nasturtium"
        backHref="/admin/items/tools"
      />
      <div className="px-4 py-4 max-w-3xl mx-auto">
        {failed ? (
          <p className="card p-4 text-sm text-red-800">
            The catalog&rsquo;s history could not be read just now, so nothing is listed. Reload the page to try again.
          </p>
        ) : (
          <CatalogReviewClient rows={rows} />
        )}
      </div>
    </main>
  );
}
