import Link from "next/link";
import { redirect } from "next/navigation";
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

export const dynamic = "force-dynamic";

export default async function SuppliesPage({searchParams}:{searchParams?:Promise<{view?:string|string[]}>}) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const today = todayPacific();
  const farm = await db.from("farms").select("id").single();
  const id = !farm.error && farm.data?.id;
  const inventory = id ? await loadInventory(db,id).catch(()=>null) : null;
  if (!id || !inventory) return <main id="main" className="mx-auto max-w-lg space-y-4 p-6">
    <h1 className="page-title">Seeds &amp; supplies</h1>
    <p role="alert">Could not verify the farm or supply counts. Reload before editing inventory.</p>
    <Link href="/admin/dashboard" className="inline-block py-3 underline">Back to Today</Link>
  </main>;
  const [planning,packetBook] = SEEDS_ENABLED && !inventory.seedIssue ?
    await Promise.all([loadSeedPlanning(db,id,today,inventory.seeds).catch(()=>null),loadPacketTerms(db,id).catch(()=>null)]) :
    [null,null];
  const view=(await searchParams)?.view;
  return <Supplies packetBook={packetBook} orders={view==="orders"} sowings={view==="sowings"} initial={{today,inventory,plan:planning?.plan ?? null,reviews:planning?.reviews,rangeEnd:season(today).end}} practice={previewOnly()} />;
}
