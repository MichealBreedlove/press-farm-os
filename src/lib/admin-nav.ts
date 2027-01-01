/**
 * Admin navigation — the single source of truth.
 *
 * BottomNav's More sheet, the dashboard's nav cards, and the Settings hub
 * all render from this list, so a page is never in one directory and
 * missing from another. Order here = display order everywhere.
 *
 * `icon` is a lucide-react component name (resolved by the client nav);
 * `flower` is a brand illustration slug for the dashboard cards.
 */

import { SEEDS_ENABLED } from "@/lib/constants";

export type AdminSurface = "sheet" | "dashboard" | "settings";

export interface AdminNavLink {
  href: string;
  label: string;
  /** Lucide icon name, e.g. "ClipboardList". */
  icon: string;
  /** Flower illustration slug under /assets/pressfarm/flowers/. */
  flower: string;
  /** Dashboard card caption (static; the dashboard may override with live stats). */
  description: string;
  /** Surfaces this link is omitted from. Default: shown everywhere its section is. */
  hideFrom?: AdminSurface[];
  /** Extra path prefixes that count as "inside" this link for active-state
   *  highlighting (e.g. Growing owns /admin/crop-plan, /admin/microgreens…). */
  matches?: string[];
}

export interface AdminNavSection {
  key: "kitchen" | "farm" | "finances" | "settings" | "stored";
  title: string;
  eyebrow: string;
  links: AdminNavLink[];
}

/** The four daily tools plus five More links. Today is the home tab. */
export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    key: "kitchen",
    title: "Kitchen",
    eyebrow: "What the chefs order",
    links: [
      { href: "/admin/orders", label: "Orders", icon: "ClipboardList", flower: "squash-blossom", description: "Orders, history and deliveries", matches: ["/admin/deliveries"] },
      { href: "/admin/availability", label: "Availability", icon: "Leaf", flower: "calendula", description: "Delivery dates and weekly updates", matches: ["/admin/weekly-update"] },
    ],
  },
  {
    key: "farm",
    title: "Farm",
    eyebrow: "The work and the ground",
    links: [
      { href: "/admin/calendar", label: "Calendar", icon: "CalendarDays", flower: "anise-hyssop", description: "Orders, tasks, plantings and harvest by day" },
      { href: "/admin/tasks", label: "Tasks", icon: "CheckSquare", flower: "borage", description: "Today's farm work" },
      {
        href: "/admin/growing",
        label: "Growing",
        icon: "Sprout",
        flower: "pea-flower",
        description: "Planting calendar · planter boxes · seeds · microgreens",
        matches: ["/admin/forecast-review", "/admin/farm-plan", "/admin/field-guide", "/admin/supplies", "/admin/reconciliation", "/admin/produce", "/admin/operations", "/admin/planning", "/admin/crop-plan", "/admin/planter-boxes", "/admin/microgreens", ...(SEEDS_ENABLED ? ["/admin/seeds"] : [])],
      },
    ],
  },
  {
    key: "finances",
    title: "Finances",
    eyebrow: "By the numbers",
    links: [
      { href: "/admin/expenses", label: "Expenses", icon: "Receipt", flower: "chive-blossom", description: "Costs and receipts" },
      { href: "/admin/reports", label: "Reports", icon: "BarChart3", flower: "green-leaf", description: "Finances, farm performance, crops and meetings", matches: ["/admin/meeting"] },
    ],
  },
  {
    key: "settings",
    title: "Setup",
    eyebrow: "Catalog, people, configuration",
    links: [
      { href: "/admin/settings", label: "Settings", icon: "Settings", flower: "fennel", description: "Users, email, data checks and other tools", hideFrom: ["settings"] },
      { href: "/admin/items", label: "Items", icon: "Carrot", flower: "nasturtium", description: "Catalog, prices, photos and growing details" },
      { href: "/admin/items/tools", label: "Catalog Tools", icon: "Sparkles", flower: "nasturtium", description: "Review, photos, import / export, AI helpers", hideFrom: ["sheet", "dashboard"], matches: ["/admin/items/review", "/admin/items/photos", "/admin/items/data", "/admin/items/audit", "/admin/items/bulk-fill"] },
      { href: "/admin/settings/users", label: "Users", icon: "Users", flower: "pansy", description: "Invite chefs, manage accounts, assign restaurants", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/settings/emails", label: "Email Settings", icon: "AtSign", flower: "chamomile", description: "Sender addresses for notifications and reminders", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/settings/data-check", label: "Data Check", icon: "ShieldCheck", flower: "thyme", description: "Verify item counts, deliveries, and import completeness", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/settings/suggestions", label: "Suggestion Box", icon: "Lightbulb", flower: "borage", description: "Ideas and feedback for improving the system", hideFrom: ["sheet", "dashboard"] },
    ],
  },
  {
    // Put away: little or no use on 2026-12-07. Shown only at the bottom of Settings.
    key: "stored",
    title: "Put away",
    eyebrow: "Off the menu, still here",
    links: [
      { href: "/admin/inbox", label: "Chef email replies", icon: "Mail", flower: "chamomile", description: "Replies to farm emails; drafts also show on Tasks", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/labor", label: "Labor", icon: "Clock", flower: "lavender", description: "Hours tracker — not in use (Micheal, 2026-12-07)", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/reports/labor-efficiency", label: "Labor per Delivery", icon: "Clock", flower: "lavender", description: "Report — needs hours to be tracked", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/notes", label: "Notes", icon: "StickyNote", flower: "pansy", description: "Field notes; row notes are on the Planting Calendar's Walk", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/forecast", label: "Forecast", icon: "TrendingUp", flower: "bachelor-button", description: "Predicted order demand", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/foraging-calendar", label: "Foraging", icon: "TreePine", flower: "green-leaf", description: "Full wild-harvest reference; in season is a Calendar layer", hideFrom: ["sheet", "dashboard"] },
      { href: "/admin/event-requests", label: "Event Requests", icon: "CalendarHeart", flower: "pea-flower", description: "Chef event requests — none so far", hideFrom: ["sheet", "dashboard"] },
    ],
  },
];

/** Five daily tabs, with the remaining destinations in More. */
export const ADMIN_TABS: { href: string; label: string; icon: string }[] = [
  { href: "/admin/dashboard", label: "Today", icon: "Home" },
  { href: "/admin/tasks", label: "Tasks", icon: "CheckSquare" },
  { href: "/admin/orders", label: "Orders", icon: "ClipboardList" },
  { href: "/admin/availability", label: "Availability", icon: "Leaf" },
  { href: "/admin/growing", label: "Growing", icon: "Sprout" },
];

/** The More sheet: every menu link that is not already a tab on the bar. */
export function adminSheetSections(): AdminNavSection[] {
  const onBar = new Set(ADMIN_TABS.map((t) => t.href));
  return adminNavFor("sheet")
    .map((s) => ({ ...s, links: s.links.filter((l) => !onBar.has(l.href)) }))
    .filter((s) => s.links.length > 0);
}

/** Links for one surface, section by section, honouring `hideFrom`. */
export function adminNavFor(surface: AdminSurface): AdminNavSection[] {
  return ADMIN_NAV_SECTIONS.map((s) => ({
    ...s,
    links: s.links.filter((l) => !l.hideFrom?.includes(surface)),
  })).filter((s) => s.links.length > 0);
}

/**
 * Which nav href should light up for a pathname. Most-specific match wins,
 * across every link's own href plus its `matches` prefixes — so
 * /admin/reports/executive lights "Reports" and /admin/microgreens/trays
 * lights "Growing".
 */
export function resolveActiveHref(pathname: string): string | null {
  const candidates: { path: string; href: string }[] = [
    { path: "/admin/briefing", href: "/admin/dashboard" },
    ...ADMIN_TABS.map((t) => ({ path: t.href, href: t.href })),
    ...ADMIN_NAV_SECTIONS.flatMap((s) =>
      s.links.flatMap((l) => [{ path: l.href, href: l.href }, ...(l.matches ?? []).map((m) => ({ path: m, href: l.href }))]),
    ),
  ];
  const hit = candidates
    .filter((c) => pathname === c.path || pathname.startsWith(c.path + "/"))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return hit?.href ?? null;
}

const visibleHrefs = [
  ...ADMIN_TABS.map(tab => tab.href),
  ...adminSheetSections().flatMap(section => section.links.map(link => link.href)),
];

/** The directory can select a specific tool. The shortened bar needs its visible parent. */
export function resolveBottomNavHref(pathname: string): string | null {
  const active = resolveActiveHref(pathname);
  if (!active) return null;
  // Chef replies share the Tasks badge and are linked from Tasks.
  if (active === "/admin/inbox") return "/admin/tasks";
  // Standalone tools without a parent tab live under Settings.
  return visibleHrefs.find(href => active === href || active.startsWith(href + "/")) ?? "/admin/settings";
}
