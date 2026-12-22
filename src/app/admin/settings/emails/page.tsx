import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { EmailSettingsClient } from "./EmailSettingsClient";
import { EditorialHero } from "@/components/shared/EditorialHero";

export default async function EmailSettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const { data: settings } = await admin.from("farm_settings").select("key, value")
    .in("key", ["email_admin", "email_order_notifications", "email_availability_updates", "email_receiver",
      "email_labor_report", "email_partner_report", "email_partner_name", "weekly_digest_recipients"]);
  const settingsMap: Record<string, string> = {};
  for (const row of settings ?? []) settingsMap[row.key] = row.value ?? "";

  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id ?? "";

  return (
    <main className="pb-24">
      <header className="page-header">
        <div className="flex items-center gap-3">
          <Link href="/admin/settings" className="text-white/70 hover:text-white min-h-0 min-w-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>
          <h1 className="page-title">Email Settings</h1>
        </div>
      </header>
      <EditorialHero
        eyebrow="Configuration"
        title="Email Settings"
        subtitle="From-addresses, sender names, templates"
        flower="allium"
        backHref="/admin/settings"
      />
      <div className="px-4 py-6">
        <EmailSettingsClient settings={settingsMap} farmId={farmId} />
      </div>
    </main>
  );
}
