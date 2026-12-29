import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/api-auth";
import { previewOnly } from "@/lib/operations/preview";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadFieldGuide } from "@/lib/operations/field-guide-server";
import FieldGuide from "./FieldGuide";

export const dynamic = "force-dynamic";

export default async function FieldGuidePage() {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status===401?"/login":"/order");
  const result=await loadFieldGuide(createAdminClient()).catch(()=>null);
  if (!result) return <main className="mx-auto max-w-xl p-6">
    <h1 className="page-title">Field guide</h1>
    <p role="alert">Could not load the full field map. Reload before editing measurements.</p>
  </main>;
  return <FieldGuide initial={result.initial} practice={previewOnly()} />;
}
