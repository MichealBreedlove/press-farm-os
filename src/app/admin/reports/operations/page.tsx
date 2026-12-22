import Link from "next/link";
import { redirect } from "next/navigation";
import { ReportTabs } from "@/components/admin/ReportTabs";
import { PrintButton } from "@/components/shared/PrintButton";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, formatDateTimePacific, todayPacific } from "@/lib/utils";
import { reportPeriod } from "@/lib/reports/field";
import { loadActivity, loadField } from "@/lib/reports/field-server";
import Summary from "./Summary";

export const dynamic = "force-dynamic";
const views = { summary: "Summary", activity: "Activity", changes: "Changes" };
type View = keyof typeof views;
const path = "/admin/reports/operations";
const url = (period: string, view: View, page = 1) =>
  path + "?period=" + period + "&view=" + view + (page > 1 ? "&page=" + page : "");
const pill = (on: boolean) => "inline-flex min-h-11 min-w-0 items-center justify-center rounded-xl px-2 py-1 font-semibold " +
  (on ? "bg-farm-green-dark text-white" : "bg-white text-farm-green-dark hover:bg-stone-100");

function Timeline({ data, view, period, page }: {
  data: Awaited<ReturnType<typeof loadActivity>>; view: View; period: string; page: number;
}) {
  return <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
    <h2 className="text-xl font-semibold text-farm-green-dark">{view === "activity" ? "Who did what" : "Record changes"} · Page {page}</h2>
    <p className="text-stone-600">{view === "activity" ?
      "Order history, signed deliveries, existing harvest entries, completed tasks and the last 12 changes per stock item. Signatures use the name entered at receiving." :
      "Changes since tracking began. Names and crop labels reflect current records. Removed entries may show only a reference. Private notes are hidden."}</p>
    {data.missing.length > 0 && <p role="alert" className="text-amber-900">Could not load {data.missing.join(", ")}. Some records or names may be missing.</p>}
    {data.invalid > 0 && <p role="alert" className="text-amber-900">Unreadable stock records excluded · {data.invalid}</p>}
    {!data.rows ? <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-950">
      Detailed changes are unavailable. <Link prefetch={false} className="font-semibold underline"
        href={url(period,"activity")}>View the existing activity timeline</Link>
    </p> : data.rows.length === 0 ? <p>No entries to show on this page.</p> :
      <ol className="divide-y divide-stone-200">{data.rows.map((r,i) =>
        <li key={i} className="space-y-1 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-stone-600">
            <span className="font-semibold uppercase tracking-wide">{r.group}</span>
            <time dateTime={r.at}>{formatDateTimePacific(r.at)} PT</time>
          </div>
          <p className="font-semibold">{r.title}</p>
          <p>{r.actor || "Name unavailable"}</p>
          {r.details.map((detail,j) => <p key={j} className="text-stone-600">{detail}</p>)}
        </li>)}</ol>}
    <nav aria-label="Activity pages" className="flex flex-wrap justify-between gap-2">
      {page > 1 && <Link prefetch={false} className={pill(false)} href={url(period, view, page - 1)}>← Newer entries</Link>}
      {data.next && <Link prefetch={false} className={pill(true)} href={url(period, view, page + 1)}>Older entries →</Link>}
    </nav>
  </section>;
}

type Props = { searchParams: Promise<{ period?: string; view?: string; page?: string }> };

export default async function FieldReportPage({ searchParams }: Props) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");
  const db = createAdminClient();
  const farm = await db.from("farms").select("id").single();
  const farmId = farm.data?.id;
  if (farm.error || !farmId) return <main className="mx-auto max-w-lg space-y-3 p-6">
    <h1 className="text-2xl font-semibold">Operations report</h1>
    <p role="alert">Could not verify the farm. Refresh to try again.</p>
    <Link className="inline-block py-3 underline" href="/admin/reports">Back to Reports</Link>
  </main>;

  const query = await searchParams;
  const view = query.view === "activity" || query.view === "changes" ? query.view : "summary";
  const page = typeof query.page === "string" && /^[1-9]\d{0,4}$/.test(query.page) ? Number(query.page) : 1;
  const today = todayPacific();
  const current = today.slice(0, 7);
  const previous = addDaysISO(current + "-01", -1).slice(0, 7);
  const period = reportPeriod(today, typeof query.period === "string" ? query.period : undefined);
  const date = (iso: string) => new Date(iso + "T12:00:00Z")
    .toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  return <main id="main" className="pb-24 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="page-header"><h1 className="page-title">Operations report</h1></header>
    <ReportTabs active="operations" />
    <div className="mx-auto max-w-3xl space-y-4 px-3 pt-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-farm-green-dark">All locations · Pacific time</p>
          <h2 className="font-display text-2xl">{date(period.start)} – {date(period.end)}</h2>
        </div>
        <PrintButton />
      </div>
      <div className="print-hide space-y-2">
        <nav aria-label="Reporting period" className="grid grid-cols-2 gap-1 sm:grid-cols-4">
          {[[current,"This month"],[previous,"Last month"],["7","Last 7 days"],["28","Last 28 days"]].map(([key,label]) =>
            <Link prefetch={false} key={key} href={url(key,view)} className={pill(period.key === key)}
              aria-current={period.key === key ? "true" : undefined}>{label}</Link>)}
        </nav>
        <form action={path} method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          <label className="min-w-0 flex-1">Choose a month
            <input type="month" key={period.key} name="period" required min="2000-01" max={current}
              defaultValue={period.rolling ? current : period.key} placeholder="YYYY-MM"
              className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-stone-300 bg-white px-2 text-base" />
          </label>
          <button type="submit" className={pill(false)}>Show month</button>
        </form>
        <nav aria-label="Operations report" className="grid grid-cols-3 gap-1 rounded-2xl border border-stone-200 bg-white p-1">
          {(Object.keys(views) as View[]).map(key => <Link key={key} prefetch={false} href={url(period.key,key)}
            aria-current={view === key ? "page" : undefined} className={pill(view === key)}>{views[key]}</Link>)}
        </nav>
      </div>
      {view === "summary" ? <Summary rolling={period.rolling} data={await loadField(db,farmId,period)} /> :
        <Timeline data={await loadActivity(db,farmId,period,page,view === "changes")} view={view} period={period.key} page={page} />}
    </div>
  </main>;
}
