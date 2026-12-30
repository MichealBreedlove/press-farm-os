import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { loadPlanning } from "@/lib/planning/server";
import { loadWeather } from "@/lib/operations/weather-server";
import { previewOnly } from "@/lib/operations/preview";
import Planning from "./Planning";
import {outlook} from "@/lib/farm-plan/outlook";

export const dynamic = "force-dynamic";

export default async function PlanningPage({searchParams}:{
  searchParams?:Promise<{run?:string;week?:string;start?:string;basis?:string;option?:string}>;
}) {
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
  const params=await searchParams;
  const estimates=params?.basis==="estimate";
  // Query strings identify a suggestion. All amounts and dates are recomputed from live records.
  const full=params?.run && params.start===today && typeof params.week==="string"
    ? outlook(data,estimates).rotations.find(r=>r.key===params.run && String(r.week)===params.week) : undefined;
  const candidate=params?.option==="fit" ? full?.alternative : full;
  return <>
    {params?.run && !candidate && <p role="status" className="mx-auto max-w-5xl bg-amber-50 p-4">
      This suggestion changed or expired. <Link href="/admin/farm-plan" className="underline">Review current gaps</Link>
    </p>}
    <Planning key={candidate ? [today,candidate.week,candidate.key,params?.basis,candidate.target,candidate.first,candidate.weeks].join("/") : "default"}
      initialRun={candidate ? {...candidate,estimates}:undefined} data={{ ...data, weather, demo: previewOnly() }} />
  </>;
}
