import Link from "next/link";
import { cn } from "@/lib/utils";

export type ReportTab = "overview" | "operations" | "executive" | "income" | "yoy" | "items" | "crops" | "production-value";

export const REPORT_TABS: { key: ReportTab; label: string; href: string }[] = [
  { key: "overview", label: "Overview", href: "/admin/reports" },
  { key: "operations", label: "Operations", href: "/admin/reports/operations" },
  { key: "executive", label: "Executive", href: "/admin/reports/executive" },
  { key: "income", label: "Income", href: "/admin/reports/income" },
  { key: "yoy", label: "Year over Year", href: "/admin/reports/yoy" },
  { key: "items", label: "Items", href: "/admin/reports/items" },
  { key: "crops", label: "Crops", href: "/admin/reports/crops" },
  { key: "production-value", label: "Self-harvest", href: "/admin/reports/production-value" },
];

/**
 * Tab strip shared by every report, so Reports reads as one page with tabs
 * (2026-12-07; same pattern as GrowingTabs). Plain links — each report is its
 * own server-rendered page and still prints on its own; the strip is left out
 * of print. Labor per Delivery is not a tab while labor tracking is put away.
 */
export function ReportTabs({ active }: { active: ReportTab }) {
  return (
    <div className="px-4 pt-4 max-w-3xl mx-auto print-hide">
      <nav
        className="flex gap-1 overflow-x-auto no-scrollbar -mx-4 px-4 border-b border-pf-master-gold/20"
        aria-label="Reports"
      >
        {REPORT_TABS.map((t) => {
          const on = t.key === active;
          return (
            <Link
              key={t.key}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex-shrink-0 px-3 min-h-[44px] inline-flex items-center text-sm whitespace-nowrap transition-colors",
                on
                  ? "text-farm-dark font-medium border-b-2 border-pf-master-gold -mb-px"
                  : "text-farm-muted hover:text-farm-dark",
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
