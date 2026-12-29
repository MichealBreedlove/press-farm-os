import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";
import { loadCrew } from "@/lib/operations/crew-server";
import { loadCosts } from "@/lib/operations/costs-server";
import { loadInventory } from "@/lib/operations/inventory-server";
import { loadPlaces } from "@/lib/operations/places-server";
import { loadWeather } from "@/lib/operations/weather-server";
import { previewOnly } from "@/lib/operations/preview";
import Operations from "./Operations";

export const dynamic = "force-dynamic";

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ panel?: string }> }) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const farm = await db.from("farms").select("id").single();
  const farmId = farm.data?.id;
  if (farm.error || !farmId) return (
    <main className="mx-auto max-w-lg space-y-3 p-6">
      <h1 className="page-title">Farm operations</h1>
      <p role="alert">Could not verify the farm. Refresh before continuing.</p>
      <Link href="/admin/dashboard" className="inline-block py-3 underline">Back to Today</Link>
    </main>
  );

  const today = todayPacific();
  const panel = (await searchParams).panel;
  const initialPanel = panel === "costs" ? "Costs" : panel === "crew" ? "Crew" : "Overview";
  // One unavailable source must never turn into a reassuring zero elsewhere.
  const [crew, inventory, places, costs, weather] = await Promise.all([
    loadCrew(db, farmId, today).catch(() => null),
    loadInventory(db, farmId).catch(() => null),
    loadPlaces(db, farmId, today).catch(() => null),
    loadCosts(db, farmId, today).catch(() => null),
    loadWeather(today).catch(() => []),
  ]);
  return <Operations key={today + initialPanel} initialPanel={initialPanel} today={today} preview={previewOnly()} crew={crew}
    inventory={inventory} places={places} costs={costs} weather={weather} />;
}
