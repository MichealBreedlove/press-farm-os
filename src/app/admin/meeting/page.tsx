import Link from "next/link";
import { redirect } from "next/navigation";
import { Printer } from "lucide-react";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { requireAdmin } from "@/lib/api-auth";
import { MEETING_DOCS, printHref, SHEET_KEYS, sheetHref } from "@/lib/meeting/docs";
import { loadLeaveOff } from "@/lib/meeting/server";
import { createClient } from "@/lib/supabase/server";
import { LeaveOffWords } from "./LeaveOffWords";

export const dynamic = "force-dynamic";

/** /admin/meeting — every document for the farm meetings, each with a Print button. The list is MEETING_DOCS. */
export default async function MeetingDocumentsPage() {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const leaveOff = await loadLeaveOff().catch(() => null);

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Meeting Documents</h1>
      </header>
      <EditorialHero eyebrow="Farm Meetings" title="Meeting Documents" subtitle="Drawn from the site’s records each time you print" flower="bachelor-button" backHref="/admin/dashboard" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <ul className="space-y-3">
          {MEETING_DOCS.map((doc) => (
            <li key={doc.key} className="card flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-52">
                <h2 className="font-semibold text-farm-dark">{doc.title}</h2>
                <p className="text-sm text-farm-muted">{doc.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Link href={doc.href} prefetch={false} aria-label={`View ${doc.title}`} className="inline-flex min-h-[44px] items-center px-3 text-sm font-medium text-farm-green">
                  View
                </Link>
                <Link href={printHref(doc.href)} prefetch={false} aria-label={`Print ${doc.title}`} className="btn-primary inline-flex min-h-[44px] items-center gap-2">
                  <Printer className="h-4 w-4" aria-hidden />
                  Print
                </Link>
              </div>
            </li>
          ))}
        </ul>
        <Link
          href={printHref(sheetHref(...SHEET_KEYS))}
          prefetch={false}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-farm-green bg-white px-4 text-sm font-medium text-farm-green"
        >
          <Printer className="h-4 w-4" aria-hidden />
          Print the maps and planting calendar together
        </Link>
        <p className="text-xs text-farm-muted">The finance pages and crop pictures print upright and the rest print sideways, so those print on their own.</p>
        <details className="card p-4">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-medium text-farm-dark">Crops left off the farm map</summary>
          {leaveOff === null ? (
            <p role="alert" className="text-sm text-red-700">This list could not be read. Refresh to try again. The farm map and calendar will not print until it can be.</p>
          ) : (
            <LeaveOffWords initial={leaveOff} />
          )}
        </details>
      </div>
    </main>
  );
}
