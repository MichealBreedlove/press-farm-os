import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { DemandGrid } from "@/components/admin/microgreens/DemandGrid";

// Always read live data. This page only uses the service-role client (no
// cookies), so without this Next's data cache replays the first load —
// a second edit then started from the copy taken before the first one.
export const dynamic = "force-dynamic";

export default async function DemandPage() {
  const admin = createAdminClient();
  const [{ data: crops }, { data: restaurants }, { data: demand }] = await Promise.all([
    (admin as any).from("microgreen_crops").select("*").eq("is_active", true).order("name"),
    (admin as any).from("restaurants").select("id, name").order("name"),
    (admin as any).from("microgreen_demand").select("*"),
  ]);

  return (
    <main className="pb-24">
      <EditorialHero
        eyebrow="Microgreens"
        title="Demand Targets"
        subtitle="Set per-unit targets per crop × restaurant × delivery day — weekly or on a multi-week cadence"
        backHref="/admin/microgreens"
      />
      <div className="px-4 max-w-5xl mx-auto">
        <DemandGrid
          crops={crops ?? []}
          restaurants={restaurants ?? []}
          demand={demand ?? []}
        />
      </div>
    </main>
  );
}
