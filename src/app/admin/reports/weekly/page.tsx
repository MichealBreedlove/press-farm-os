import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { weeklyPair } from "@/lib/reports/weekly-server";
import { todayPacific } from "@/lib/utils";
import WeeklyReport from "./WeeklyReport";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ week?: string; live?: string }> };

export default async function WeeklyPage({ searchParams }: Props) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const params = await searchParams;
  const live = params.live === "1";
  const pair = await weeklyPair(createAdminClient(), todayPacific(), params.week, live ? "live" : "view").catch(() => null);
  return <main className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-4 print:pb-0">
    <Link href="/admin/reports" className="inline-block py-2 underline print:hidden">Back to reports</Link>
    {pair ? <WeeklyReport {...pair} live={live} /> : <section role="alert">
      <h1 className="text-xl font-semibold">Weekly management report unavailable</h1>
      <p>We could not verify all the records. Refresh to try again.</p>
      {!live && <Link className="inline-block py-3 underline" prefetch={false}
        href={{ pathname: "/admin/reports/weekly", query: { week: params.week, live: "1" } }}>Check latest records</Link>}
    </section>}
  </main>;
}
