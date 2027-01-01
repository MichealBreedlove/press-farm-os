import { todayPacific } from "@/lib/utils";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { EmailSettingsClient } from "./EmailSettingsClient";

export default async function EmailSettingsPage() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const admin = createAdminClient();
  const { data: settings } = await admin.from("farm_settings").select("key, value")
    .in("key", ["email_admin", "email_order_notifications", "email_availability_updates", "email_receiver",
      "email_labor_report", "email_partner_report", "email_partner_name", "weekly_digest_recipients"]);
  const settingsMap: Record<string, string> = {};
  for (const row of settings ?? []) settingsMap[row.key] = row.value ?? "";

  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id ?? "";

  return (
    <main className="mx-auto max-w-3xl pb-24">
      <div className="px-4 py-6">
        <EmailSettingsClient settings={settingsMap} farmId={farmId} today={todayPacific()} />
      </div>
    </main>
  );
}
