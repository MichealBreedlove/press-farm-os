import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { SuggestionBoxClient } from "./SuggestionBoxClient";

export default async function SuggestionsPage() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const admin = createAdminClient();

  const { data: suggestions } = await (admin as any)
    .from("suggestions")
    .select("*")
    .order("created_at", { ascending: false });

  const { data: farms } = await (admin as any).from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id ?? "";

  return (
    <main className="mx-auto max-w-3xl pb-24">
      <div className="px-4 py-6">
        <SuggestionBoxClient suggestions={suggestions ?? []} farmId={farmId} />
      </div>
    </main>
  );
}
