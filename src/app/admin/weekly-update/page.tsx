import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { WeeklyUpdateClient } from "./WeeklyUpdateClient";
import {
  buildWeeklyUpdateData,
  parseWeeklyUpdateDraft,
  reconcileTaskLines,
  upcomingMondayISO,
} from "@/lib/weekly-update";

export const dynamic = "force-dynamic";

export default async function WeeklyUpdatePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const { data: settings } = await admin
    .from("farm_settings")
    .select("key, value")
    .in("key", [
      "weekly_update_general_note",
      "weekly_update_recipients",
      "weekly_update_draft",
      "weekly_update_postponed_week",
      "weekly_update_send_after",
    ]);
  const settingsMap: Record<string, string> = {};
  for (const row of settings ?? []) settingsMap[row.key] = row.value ?? "";

  // Live-built draft + any saved edits for this week. The client starts from
  // the saved draft when one exists (so edits survive reloads), and can reset
  // back to the live build at any time.
  const weekAnchor = upcomingMondayISO();
  const liveData = await buildWeeklyUpdateData(admin);
  const savedDraft = parseWeeklyUpdateDraft(settingsMap.weekly_update_draft);
  // A saved draft keeps its edits, but tasks finished since it was saved
  // move from "on the list" to "done" so the page never shows stale status.
  const draftData =
    savedDraft && savedDraft.weekOf === weekAnchor
      ? reconcileTaskLines(savedDraft.data, liveData)
      : null;

  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id ?? "";

  // Active chef accounts, offered as a recipient picker (never auto-included).
  const { data: chefProfiles } = await admin
    .from("profiles")
    .select("id, full_name")
    .eq("role", "chef")
    .eq("is_active", true);
  // One auth listing instead of a getUserById round-trip per chef. The
  // farm has well under 1,000 accounts, so a single page covers everyone.
  const { data: authList } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string>();
  for (const u of authList?.users ?? []) {
    if (u.email) emailById.set(u.id, u.email.toLowerCase());
  }
  const chefs: { name: string; email: string }[] = [];
  const seen = new Set<string>();
  for (const chef of chefProfiles ?? []) {
    const email = emailById.get(chef.id);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    chefs.push({ name: chef.full_name ?? email, email });
  }
  chefs.sort((a, b) => a.name.localeCompare(b.name));

  return (
    <main className="pb-24">
      <header className="page-header">
        <div className="flex items-center gap-3">
          <h1 className="page-title">Weekly Update</h1>
        </div>
      </header>
      <EditorialHero
        eyebrow="Communications"
        title="Weekly Update"
        subtitle="Choose who gets Monday’s farm update, what it says and when it goes out."
        flower="calendula"
        backHref="/admin/dashboard"
      />
      <div className="px-4 py-6 max-w-3xl mx-auto">
        <WeeklyUpdateClient
          settings={settingsMap}
          farmId={farmId}
          chefs={chefs}
          liveData={liveData}
          draftData={draftData}
          weekAnchor={weekAnchor}
        />
      </div>
    </main>
  );
}
