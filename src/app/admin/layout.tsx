import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BottomNav } from "@/components/admin/BottomNav";
import { getOpenTaskCount } from "@/lib/tasks/queries";
import type { Profile } from "@/types";

/**
 * Count unread inbound replies for the BottomNav badge.
 *
 * Wrapped in try/catch because migration 047 introduces this table — if it
 * hasn't been applied yet, the count query throws and we return 0 rather
 * than blowing up every admin page.
 */
async function getInboxUnreadCount(
  admin: ReturnType<typeof createAdminClient>,
): Promise<number> {
  try {
    const { count, error } = await admin
      .from("inbound_messages")
      .select("id", { count: "exact", head: true })
      .eq("status", "unread");
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Admin layout — wraps all /admin/* pages.
 * Auth check: redirects non-admins to /order, unauthenticated to /login.
 * Includes BottomNav client component for tab navigation.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  // The two nav badges don't depend on who is signed in, so they start now
  // and run alongside the sign-in check instead of after it. This layout is
  // the last thing every admin page waits for; in series it added four
  // round-trips to the database (2–4 s on a slow day, measured 2026-11-30).
  // Nothing is shown from them unless the admin check below passes.
  // Tolerant to the tables not existing yet (returns 0).
  const admin = createAdminClient();
  const badges = Promise.all([
    getInboxUnreadCount(admin),
    (async () => {
      try {
        const { data: farms } = await admin.from("farms").select("id").limit(1);
        const farmId = farms?.[0]?.id;
        return farmId ? await getOpenTaskCount(admin, farmId) : 0;
      } catch {
        return 0; // migration 062 not applied yet
      }
    })(),
  ]).catch(() => [0, 0] as [number, number]);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profileRaw } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();
  const profile = profileRaw as Pick<Profile, "role" | "is_active"> | null;

  if (!profile || profile.role !== "admin" || !profile.is_active) {
    redirect("/order");
  }

  const [inboxUnreadCount, tasksOpenCount] = await badges;

  return (
    <div className="min-h-screen bg-farm-cream">
      {/* Main content — padded bottom for bottom nav */}
      <div className="pb-20">{children}</div>
      <BottomNav inboxUnreadCount={inboxUnreadCount} tasksOpenCount={tasksOpenCount} />
    </div>
  );
}
