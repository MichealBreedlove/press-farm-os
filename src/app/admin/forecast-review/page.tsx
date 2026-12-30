import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { readReview } from "@/lib/forecast-review/server";
import ForecastReview from "./ForecastReview";

export const dynamic = "force-dynamic";

export default async function ForecastPage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const data = await readReview(todayPacific()).catch(() => null);
  return <main className="mx-auto max-w-4xl space-y-3 px-4 pb-28 pt-4">
    <Link href="/admin/farm-plan" prefetch={false} className="inline-block py-2 font-semibold underline">Farm outlook</Link>
    {data ? <ForecastReview data={data} /> : <section>
      <h1 className="page-title">Forecast review</h1>
      <p role="alert">We could not verify the farm and its catalog. Refresh before using forecasts.</p>
    </section>}
  </main>;
}
