import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";
import { loadBriefing } from "@/lib/briefing/server";
import { Briefing } from "./Briefing";

export const dynamic = "force-dynamic";
export default async function DailyPage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const farm = await db.from("farms").select("id").single();
  if (farm.error || !farm.data?.id) return <main className="p-5" role="alert">Could not verify the farm. Refresh before relying on the briefing.</main>;
  const data = await loadBriefing(db, farm.data.id, todayPacific());
  return <Briefing data={data} />;
}
