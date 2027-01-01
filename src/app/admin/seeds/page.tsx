import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { GrowingTabs } from "@/components/admin/GrowingTabs";
import { todayPacific } from "@/lib/utils";
import { SEEDS_ENABLED } from "@/lib/constants";
import { activeSeedLot, lowSeedLot } from "@/lib/seed-lots";
import { SeedsClient } from "./SeedsClient";
import type { SeedWithItem } from "@/types";

export const dynamic = "force-dynamic";

export default async function AdminSeedsPage() {
  if (!SEEDS_ENABLED) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const { data: seedsRaw } = await admin
    .from("seeds_with_on_hand")
    .select("*, item:items(id, name, category)")
    .order("status", { ascending: true })
    .order("variety");

  const seeds = (seedsRaw ?? []) as SeedWithItem[];

  const activeCount = seeds.filter(activeSeedLot).length;
  const lowCount = seeds.filter(lowSeedLot).length;
  const exhaustedCount = seeds.filter((s) => s.status === "exhausted").length;
  const currentYear = Number(todayPacific().slice(0, 4));
  const oldSeedCount = seeds.filter(
    (s) => activeSeedLot(s) && s.packed_for_year != null && s.packed_for_year <= currentYear - 2,
  ).length;

  const subtitleParts: string[] = [`${activeCount} active`];
  if (lowCount > 0) subtitleParts.push(`${lowCount} low`);
  if (oldSeedCount > 0) subtitleParts.push(`${oldSeedCount} old`);
  const subtitle = subtitleParts.join(" · ");

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Seeds</h1>
      </header>
      <EditorialHero
        eyebrow="Growing"
        title="Seed Inventory"
        subtitle={subtitle}
        flower="calendula"
        backHref="/admin/growing"
      />
      <GrowingTabs active="seeds" />

      <div className="px-4 py-4 max-w-3xl mx-auto">
        <Link
          href="/admin/seeds/order"
          className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-farm-dark/5 bg-white px-4 py-3 shadow-sm hover:bg-farm-cream/40 min-h-[52px]"
        >
          <span>
            <span className="block text-sm font-medium text-farm-dark">Seed order from the plan</span>
            <span className="block text-[11px] text-farm-muted mt-0.5">
              What the planned plantings on the Planting Calendar need, against what is on the shelf.
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-farm-muted flex-shrink-0" aria-hidden="true" />
        </Link>
        <Link href="/admin/supplies" className="mb-3 inline-flex min-h-11 items-center text-sm font-semibold text-farm-green-dark underline">
          Check seed and supply reorder alerts
        </Link>
        <SeedsClient
          currentYear={currentYear}
          seeds={seeds}
          stats={{ active: activeCount, low: lowCount, exhausted: exhaustedCount, oldSeed: oldSeedCount }}
        />
      </div>
    </main>
  );
}
