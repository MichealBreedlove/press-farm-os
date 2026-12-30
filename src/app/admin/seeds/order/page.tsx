import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/api-auth";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { GrowingTabs } from "@/components/admin/GrowingTabs";
import { SEEDS_ENABLED } from "@/lib/constants";
import { loadLots } from "@/lib/operations/inventory-server";
import { loadSeedPlanning, season } from "@/lib/operations/reorder-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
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

  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const admin = createAdminClient();
  const today = todayPacific();
  const range = season(today);
  const farm = await admin.from("farms").select("id").single();
  const id = !farm.error && farm.data?.id;
  const planning = id ? await loadLots(admin,id).then(lots=>loadSeedPlanning(admin,id,today,lots)).catch(()=>null) : null;
  if (!planning) return <main className="mx-auto max-w-xl space-y-4 p-5">
    <h1 className="page-title">Seed order</h1>
    <p role="alert">Could not confirm the calendar and available lots. Check seed counts and reload before ordering.</p>
    <Link className="inline-block py-3 underline" href="/admin/seeds">Back to seed lots</Link>
  </main>;
  const {plan:lines,reviews}=planning;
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
            ? reviews.length ? "Check recent seed use before ordering" : "Nothing planned and unsown in the next twelve months"
            : `${lines.length} crop${lines.length === 1 ? "" : "s"} planned · ${toOrder} to order · ${byHand} to compare by hand`
        }
        flower="calendula"
        backHref="/admin/seeds"
      />
      <GrowingTabs active="seeds" />
      <div className="px-4 py-4 max-w-3xl mx-auto">
        <Link href="/admin/supplies?view=sowings" className="inline-flex min-h-11 items-center text-sm font-semibold text-farm-green-dark underline">
          {reviews.length ? "Check seed use ("+reviews.length+") and view sowings" : "View sowings by date"}
        </Link>
        <Link href="/admin/supplies?view=orders" className="flex min-h-11 items-center text-sm font-semibold text-farm-green-dark underline">
          Check packet quantities and order deadlines
        </Link>
        <SeedOrderClient lines={lines} todayIso={today} rangeEnd={range.end} />
      </div>
    </main>
  );
}
