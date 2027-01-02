import { timeAdminStage } from "@/lib/admin-latency";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminFarmIds } from "@/lib/admin-farms";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { loadInventory } from "@/lib/operations/inventory-server";
import { loadPacketTerms } from "@/lib/operations/seed-purchases-server";
import { loadSeedPlanning, season } from "@/lib/operations/reorder-server";
import { todayPacific } from "@/lib/utils";
import { SEEDS_ENABLED } from "@/lib/constants";
import Supplies from "./Supplies";

async function loadSupplies(db: ReturnType<typeof createAdminClient>, id: string, today: string) {
  const inventory = timeAdminStage("supplies.inventory", () => loadInventory(db, id)).catch(() => null);
  const lots = inventory.then(data => data && !data.seedIssue ? data.seeds : null);
  const [counts, planning, terms] = await Promise.all([
    inventory,
    SEEDS_ENABLED ? timeAdminStage("supplies.planning", () => loadSeedPlanning(db, id, today, lots)).catch(() => null) : null,
    SEEDS_ENABLED ? timeAdminStage("supplies.packetTerms", () => loadPacketTerms(db, id)).catch(() => null) : null,
  ]);
  return { inventory: counts, planning, packetBook: counts && !counts.seedIssue ? terms : null };
}

export default async function SuppliesPage({searchParams}:{searchParams?:Promise<{view?:string|string[]}>}) {
  const auth = await timeAdminStage("supplies.authorization", async () => requireAdmin(await createClient()));
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const today = todayPacific();
  const { only: id } = await adminFarmIds();
  const data = id ? await loadSupplies(db, id, today) : null;
  if (!data?.inventory) return <main id="main" className="mx-auto max-w-lg space-y-4 p-6">
    <h1 className="page-title">Seeds &amp; supplies</h1>
    <p role="alert">Could not verify the farm or supply counts. Reload before editing inventory.</p>
    <Link href="/admin/dashboard" className="inline-block py-3 underline">Back to Today</Link>
  </main>;
  const { inventory, planning, packetBook } = data;
  const view=(await searchParams)?.view;
  return <Supplies packetBook={packetBook} orders={view==="orders"} sowings={view==="sowings"} initial={{today,inventory,plan:planning?.plan ?? null,reviews:planning?.reviews,rangeEnd:season(today).end}} practice={previewOnly()} />;
}
