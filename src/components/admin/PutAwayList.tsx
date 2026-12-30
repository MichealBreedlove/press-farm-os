import Link from "next/link";
import type { AdminNavLink } from "@/lib/admin-nav";

/** Less frequent tools are available in Settings. */
export function PutAwayList({ links }: { links: AdminNavLink[] }) {
  if (links.length === 0) return null;
  return (
    <section aria-label="Additional tools">
      <div className="card divide-y divide-farm-dark/5">
        {links.map((card) => (
          <Link key={card.href} href={card.href} className="flex items-center justify-between gap-3 px-4 py-3 min-h-[52px]">
            <span className="min-w-0">
              <span className="block text-sm text-farm-dark">{card.label}</span>
              <span className="block text-xs text-farm-muted">{card.description}</span>
            </span>
            <span className="text-farm-muted/60 flex-shrink-0" aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
