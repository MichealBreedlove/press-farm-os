import { notFound, redirect } from "next/navigation";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { GrowingTabs } from "@/components/admin/GrowingTabs";
import { SEEDS_ENABLED } from "@/lib/constants";
import { growingFromItem, parseFieldLayout, seedOrderList, toPlantingRow } from "@/lib/planting-calendar";
import { loadSeedLots } from "@/lib/planting-calendar/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { SeedOrderClient } from "./SeedOrderClient";

export const dynamic = "force-dynamic";

/**
 * /admin/seeds/order — the seed order from the plan (Planting Calendar
 * build 5). Every crop and variety with a planting that is planned and not
 * yet sown in the next twelve months: the seed those plantings take, what is
 * on the shelf, and what is short. The sums are in
 * src/lib/planting-calendar/seed-order.ts.
 */
export default async function SeedOrderPage() {
  if (!SEEDS_ENABLED) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const today = todayPacific();
  // Sowings up to two weeks late are still to do; twelve months ahead is one season's order.
  const range = { start: addDaysISO(today, -14), end: addDaysISO(today, 365) };

  const [plantingsRes, itemsRes, lots, layoutRes] = await Promise.all([
    // Status is checked in seedOrderList (a planting with none reads as planned).
    admin.from("plantings").select("*").gte("sow_date", range.start).lte("sow_date", range.end).order("sow_date").limit(1000),
    admin.from("items").select("id, name, seeds_per_row_ft, seeds_per_cell").eq("is_archived", false),
    loadSeedLots(admin),
    admin.from("farm_settings").select("key, value").eq("key", "field_layout"),
  ]);

  const crops = new Map(
    (itemsRes.data ?? []).map((i) => {
      const g = growingFromItem(i);
      return [i.id, { name: i.name, seeds_per_row_ft: g.seeds_per_row_ft, seeds_per_cell: g.seeds_per_cell }];
    }),
  );
  const lines = seedOrderList(
    (plantingsRes.data ?? []).map(toPlantingRow),
    crops,
    lots,
    parseFieldLayout(layoutRes.data?.[0]?.value),
    range,
  );
  const toOrder = lines.filter((l) => (l.toOrder ?? 0) > 0).length;
  const byHand = lines.filter((l) => l.toOrder === null).length;

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Seed order</h1>
      </header>
      <EditorialHero
        eyebrow="Seeds"
        title="Seed Order"
        subtitle={
          lines.length === 0
            ? "Nothing planned and unsown in the next twelve months"
            : `${lines.length} crop${lines.length === 1 ? "" : "s"} planned · ${toOrder} to order · ${byHand} to compare by hand`
        }
        flower="calendula"
        backHref="/admin/seeds"
      />
      <GrowingTabs active="seeds" />
      <div className="px-4 py-4 max-w-3xl mx-auto">
        <SeedOrderClient lines={lines} todayIso={today} rangeEnd={range.end} />
      </div>
    </main>
  );
}
