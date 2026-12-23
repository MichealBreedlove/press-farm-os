import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { loadPlanning } from "@/lib/planning/server";
import { loadWeather } from "@/lib/operations/weather-server";
import { previewOnly } from "@/lib/operations/preview";
import Planning from "./Planning";

export const dynamic = "force-dynamic";

export default async function PlanningPage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const today = todayPacific();
  const [data, weather] = await Promise.all([
    loadPlanning(today).catch(() => null),
    loadWeather(today).catch(() => []),
  ]);
  if (!data) return (
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="page-title">Farm planning</h1>
      <p role="alert">Some records could not load. Refresh before using the forecast.</p>
      <Link href="/admin/dashboard" className="inline-block py-3 font-semibold text-farm-green underline">Back to Today</Link>
    </main>
  );
  return <Planning data={{ ...data, weather, demo: previewOnly() }} />;
}
