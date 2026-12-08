import Link from "next/link";
import type { AdminNavLink } from "@/lib/admin-nav";

/** Pages taken off the menu because they are not in use — listed at the bottom of Settings. */
export function PutAwayList({ links }: { links: AdminNavLink[] }) {
  if (links.length === 0) return null;
  return (
    <section className="pt-6" aria-label="Put away">
      <h2 className="text-xs font-bold uppercase tracking-wider text-farm-muted">Put away</h2>
      <p className="text-xs text-farm-muted mt-1 mb-2">Off the menu because they are not in use. Nothing was deleted.</p>
      <div className="card divide-y divide-farm-dark/5">
        {links.map((card) => (
          <Link key={card.href} href={card.href} className="flex items-center justify-between gap-3 px-4 py-3 min-h-[52px]">
            <span className="min-w-0">
              <span className="block text-sm text-farm-dark">{card.label}</span>
              <span className="block text-xs text-farm-muted truncate">{card.description}</span>
            </span>
            <span className="text-farm-muted/60 flex-shrink-0" aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
