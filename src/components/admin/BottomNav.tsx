"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AtSign,
  BarChart3,
  Bean,
  Boxes,
  CalendarDays,
  CalendarHeart,
  Carrot,
  CheckSquare,
  ClipboardList,
  Clock,
  FileText,
  Home,
  Leaf,
  Lightbulb,
  LogOut,
  Mail,
  Map,
  Menu,
  Newspaper,
  PackageOpen,
  Printer,
  Receipt,
  Settings,
  ShieldCheck,
  Sparkles,
  Sprout,
  StickyNote,
  TreePine,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { purgeServiceWorkerCache } from "@/components/shared/sw-purge";
import { ADMIN_TABS, adminSheetSections, resolveBottomNavHref } from "@/lib/admin-nav";
import { cn } from "@/lib/utils";

/** Icon name (from src/lib/admin-nav.ts) → component. Unknown names fall
 *  back to a generic dot so a typo never crashes the nav. */
const ICONS: Record<string, LucideIcon> = {
  AtSign, BarChart3, Bean, Boxes, CalendarDays, CalendarHeart, Carrot, CheckSquare,
  ClipboardList, Clock, FileText, Home, Leaf, Lightbulb, Mail, Map, Newspaper,
  PackageOpen, Printer, Receipt, Settings, ShieldCheck, Sparkles, Sprout, StickyNote, TreePine,
  TrendingUp, Users,
};
const iconFor = (name: string): LucideIcon => ICONS[name] ?? Menu;

const NAV_ITEMS = ADMIN_TABS.map((t) => ({ label: t.label, Icon: iconFor(t.icon), href: t.href }));

const MENU_LINKS = adminSheetSections().flatMap(s =>
  s.links.map(({ label, icon, href, description }) => ({ label, Icon: iconFor(icon), href, description }))
);

interface BottomNavProps {
  /** Stream both counts after the page and navigation become usable. */
  counts?: Promise<[number, number]>;
  /** Unread chef replies contribute to the Tasks badge. */
  inboxUnreadCount?: number;
  /** Count of open tasks due today/overdue — badge on the Tasks tab. */
  tasksOpenCount?: number;
}

function TaskBadge({ counts, inboxUnreadCount = 0, tasksOpenCount = 0 }: BottomNavProps) {
  const [unread, tasks] = counts ? use(counts) : [inboxUnreadCount, tasksOpenCount];
  const badge = unread + tasks;
  if (badge <= 0) return null;
  return (
    <span
      className="absolute -top-1.5 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[9px] font-semibold flex items-center justify-center leading-none"
      aria-label={`${badge} open`}
    >
      {badge > 9 ? "9+" : badge}
    </span>
  );
}

export function BottomNav(props: BottomNavProps) {
  const pathname = usePathname();
  // The admin layout persists across pages. Reset the menu and release its
  // scroll lock on navigation, including browser Back and Forward.
  return <RouteNav key={pathname} pathname={pathname} {...props} />;
}

function RouteNav({ pathname, ...badgeProps }: BottomNavProps & { pathname: string }) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  // Lock body scroll while the sheet is up.
  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Back and Forward can switch sections without a new pathname.
    const dismiss = () => setMenuOpen(false);
    window.addEventListener("popstate", dismiss);
    return () => {
      window.removeEventListener("popstate", dismiss);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);

  async function handleSignOut() {
    // Confirm first — same guard ChefNav uses against accidental taps.
    if (!window.confirm("Sign out of Press Farm?")) return;
    const supabase = createClient();
    await supabase.auth.signOut();
    purgeServiceWorkerCache();
    router.push("/login");
  }

  const activeHref = resolveBottomNavHref(pathname);
  const isActive = (href: string) => href === activeHref;
  const inMore = MENU_LINKS.some(link => isActive(link.href));

  return (
    <>
      {/* MORE SHEET — destinations outside the daily bar */}
      {menuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All admin pages"
          className="fixed inset-x-0 top-0 bottom-[var(--admin-nav-h)] z-40 bg-white overflow-y-auto overscroll-contain"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="px-5 pt-6 pb-8 max-w-3xl mx-auto">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-display text-2xl text-farm-dark">More</h2>
              <button
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="w-11 h-11 -mr-2 flex items-center justify-center text-farm-muted hover:text-farm-dark transition-colors"
              >
                <X className="w-6 h-6" strokeWidth={1.5} />
              </button>
            </div>

            <nav aria-label="More tools" className="divide-y divide-farm-dark/10 rounded-2xl border border-farm-dark/10">
              {MENU_LINKS.map(({ label, Icon, href, description }) => (
                <Link key={href} href={href} prefetch={false} aria-label={label}
                  aria-current={isActive(href) ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "flex min-h-14 items-center gap-3 px-3 py-3 first:rounded-t-2xl last:rounded-b-2xl hover:bg-farm-cream",
                    isActive(href) ? "bg-farm-green-light text-farm-green-dark" : "text-farm-dark"
                  )}>
                  <Icon className="h-5 w-5 shrink-0 text-farm-green" strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{label}</span>
                    <span className="block text-xs leading-5 text-stone-600">{description}</span>
                  </span>
                  <span aria-hidden className="text-xl text-farm-muted">›</span>
                </Link>
              ))}
            </nav>

            <button
              onClick={handleSignOut}
              className="mt-8 w-full flex items-center justify-center gap-2 rounded-xl border border-farm-dark/10 px-3 py-3 min-h-[48px] text-sm font-medium text-farm-muted hover:text-red-600 hover:border-red-200 transition-colors"
            >
              <LogOut className="w-5 h-5" strokeWidth={1.5} />
              Sign Out
            </button>
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        className="fixed bottom-0 left-0 right-0 bg-white shadow-nav z-50 safe-bottom"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex items-stretch h-[var(--admin-nav-h)]">
          {NAV_ITEMS.map(({ label, Icon, href }) => {
            const active = !menuOpen && isActive(href);
            return (
              <Link
                key={href}
                href={href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  "relative flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] leading-3 font-medium transition-colors",
                  active ? "text-farm-green" : "text-farm-muted"
                )}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.5 : 1.5} />
                  {href === "/admin/tasks" && (
                    <Suspense fallback={null}>
                      <TaskBadge {...badgeProps} />
                    </Suspense>
                  )}
                </div>
                <span className="admin-nav-label">{label}</span>
                {active && (
                  <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-farm-green" />
                )}
              </Link>
            );
          })}

          {/* Keep More highlighted while browsing any of its five destinations. */}
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-current={inMore ? "true" : undefined}
            className={cn(
              "relative flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[10px] leading-3 font-medium transition-colors",
              menuOpen || inMore ? "text-farm-green" : "text-farm-muted"
            )}
          >
            <div className="relative">
              {menuOpen ? (
                <X className="w-5 h-5" strokeWidth={2.5} />
              ) : (
                <Menu className="w-5 h-5" strokeWidth={1.5} />
              )}

            </div>
            <span className="admin-nav-label">More</span>
            {(menuOpen || inMore) && (
              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-farm-green" />
            )}
          </button>
        </div>
      </nav>
    </>
  );
}
