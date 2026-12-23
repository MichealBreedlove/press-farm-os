import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { loadProduce } from "@/lib/produce-server";
import { todayPacific } from "@/lib/utils";
import Produce from "./Produce";

export const dynamic = "force-dynamic";

export default async function ProducePage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const farm = await db.from("farms").select("id").single();
  const preview = previewOnly();
  const data = farm.error || !farm.data?.id ? null
    : await loadProduce(db, farm.data.id, todayPacific(), preview).catch(() => null);
  if (!data) return <main id="main" className="mx-auto max-w-lg space-y-3 p-6">
    <h1 className="page-title">Produce inventory</h1>
    <p role="alert">We could not verify the farm or stock records. Refresh before making changes.</p>
    <Link href="/admin/dashboard" className="inline-block py-3 underline">Back to Today</Link>
  </main>;
  return <Produce key={data.today} initial={data} preview={preview} />;
}
