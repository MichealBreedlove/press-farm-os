import { timeAdminStage } from "@/lib/admin-latency";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EditorialHero } from "@/components/shared/EditorialHero";

/**
 * Catalog tools (2026-12-07) — the five catalog side-pages behind one link,
 * so the catalog list and Settings each carry one entry instead of five.
 */
const TOOLS: { href: string; title: string; blurb: string }[] = [
  { href: "/admin/items/review", title: "Review", blurb: "Items never delivered — tick what to archive" },
  { href: "/admin/items/photos", title: "Photos", blurb: "Add, match or remove catalog photos in bulk" },
  { href: "/admin/items/data", title: "Import / Export", blurb: "The catalog as a CSV, out and back in" },
  { href: "/admin/items/audit", title: "Catalog Audit (AI)", blurb: "Looks for duplicates and items that belong under a parent" },
  { href: "/admin/items/bulk-fill", title: "Bulk Fill (AI)", blurb: "Drafts descriptions for items with empty fields" },
];

export default async function CatalogToolsPage() {
  const supabase = await createClient();
  const { data: { user } } = await timeAdminStage("catalog.session", () => supabase.auth.getUser());
  if (!user) redirect("/login");

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Catalog tools</h1>
      </header>
      <EditorialHero eyebrow="Catalog" title="Catalog Tools" subtitle="Review, photos, import and export, AI helpers" flower="nasturtium" backHref="/admin/items" />
      <div className="px-4 py-4 max-w-3xl mx-auto space-y-2">
        {TOOLS.map((t) => (
          <Link key={t.href} href={t.href} prefetch={false} className="card-interactive flex items-center justify-between gap-3 px-4 py-4 min-h-[64px]">
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-farm-dark">{t.title}</span>
              <span className="block text-xs text-farm-muted mt-0.5">{t.blurb}</span>
            </span>
            <span className="text-farm-muted/60 flex-shrink-0" aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
