import Link from "next/link";
import { formatDateShort, addDaysISO } from "@/lib/utils";
import { windowLabel } from "@/lib/tasks/due";
import { formatLocation } from "@/lib/tasks/location";
import type { dashboardDeliveryDays, dashboardWork } from "@/lib/dashboard-operations";

type Work = ReturnType<typeof dashboardWork>;
type DeliveryDay = ReturnType<typeof dashboardDeliveryDays>[number];
type HarvestEstimate = { id: string; label: string; where: string | null; date: string; planned: boolean };

function Heading({ title, href, action }: { title: string; href: string; action: string }) {
  return <div className="flex flex-wrap items-center justify-between gap-2 mb-3"><h2 className="text-lg font-semibold text-farm-dark">{title}</h2><Link href={href} className="min-h-[44px] inline-flex items-center text-sm font-semibold text-farm-green underline underline-offset-2">{action} →</Link></div>;
}
function Unavailable({ text }: { text: string }) {
  return <p role="alert" className="rounded-lg p-3 bg-amber-50 text-sm text-amber-900">{text} could not load. Refresh before relying on these counts.</p>;
}

export function DashboardOperations({ today, work, days, harvests }: {
  today: string; work: Work | null; days: DeliveryDay[] | null; harvests: HarvestEstimate[] | null;
}) {
  const horizon = addDaysISO(today, 7);
  const relevantDays = (days?.filter((d) => d.date <= horizon) ?? []).sort((a, b) =>
    Number(b.date === today) - Number(a.date === today) ||
    Number(b.pending.length > 0) - Number(a.pending.length > 0) || a.date.localeCompare(b.date));
  return (
    <div className="space-y-5">
      <section className="card p-4" aria-label="Daily work">
        <Heading title="Farm work today" href="/admin/tasks" action="Open tasks" />
        {work === null ? <Unavailable text="Task data" /> : <>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Due now", count: work.due.length, style: "text-farm-dark" },
              { label: "Overdue", count: work.overdue, style: work.overdue ? "text-red-800" : "text-farm-dark" },
              { label: "Urgent", count: work.urgent, style: work.urgent ? "text-red-800" : "text-farm-dark" },
            ].map((metric) => <div key={metric.label} className="rounded-xl bg-farm-cream p-3"><p className={"text-2xl font-bold tabular-nums " + metric.style}>{metric.count}</p><p className="text-xs font-medium text-farm-muted">{metric.label}</p></div>)}
          </div>
          {work.due.length ? <ul className="mt-3 divide-y divide-farm-dark/10">
            {work.due.slice(0, 6).map((t) => (
              <li key={t.id}><Link href={`/admin/tasks/${t.id}/edit`} className="py-3 min-h-[52px] block hover:text-farm-green">
                <div className="flex gap-2 items-start justify-between"><p className="font-semibold text-farm-dark break-words">{t.title}</p>{t.priority === 1 && <span className="badge-red shrink-0">Urgent</span>}</div>
                <p className="text-sm text-farm-muted mt-1">{t.assignee_names.join(", ") || "Anyone / unassigned"} · {formatLocation(t) ?? "Location not set"}</p>
                {t.due_date >= today && windowLabel(t) && <p className="text-xs text-farm-muted mt-1">{windowLabel(t)}</p>}
                {t.due_date < today && <p className="text-xs font-medium text-red-800 mt-1">Overdue · {formatDateShort(t.due_date)}</p>}
              </Link></li>
            ))}
          </ul> : <p className="text-sm text-farm-muted mt-3">No actionable tasks due today.</p>}
          {work.due.length > 6 && <Link href="/admin/tasks" className="block text-sm text-farm-green font-semibold mt-2">View {work.due.length - 6} more tasks →</Link>}
          <p className="text-sm text-farm-muted mt-3">{work.upcoming.length} upcoming actionable tasks in the next 7 days. Overdue and urgent are subsets of due now.</p>
        </>}
      </section>
      <section className="card p-4" aria-label="Crew assignments">
        <Heading title="Crew assignments" href="/admin/tasks" action="Manage tasks" />
        {work === null ? <Unavailable text="Crew assignments" /> : work.workload.length === 0 ? <p className="text-sm text-farm-muted">No crew assignments found.</p> : <>
          <table className="w-full text-left text-sm">
            <thead><tr className="text-xs text-farm-muted border-b border-farm-dark/10"><th scope="col" className="py-2">Person</th><th scope="col" className="text-right py-2">Due now</th><th scope="col" className="text-right py-2">Next 7 days</th></tr></thead>
            <tbody className="divide-y divide-farm-dark/10">{work.workload.map((row) => <tr key={row.id ?? "shared"}><th scope="row" className="py-3 pr-2 font-semibold text-farm-dark">{row.name}</th><td className="text-right tabular-nums">{row.todo}</td><td className="text-right tabular-nums">{row.upcoming}</td></tr>)}</tbody>
          </table>
          <p className="text-xs text-farm-muted mt-3">Shared assignments appear for each assigned person. The task total above counts each task once.</p>
        </>}
      </section>
      <section className="card p-4" aria-label="Delivery handoffs">
        <Heading title="Delivery handoffs" href="/admin/orders" action="All orders" />
        <p className="text-sm text-farm-muted mb-3">Open handoffs through {formatDateShort(horizon)}, including past dates still open. One entry per delivery day.</p>
        {days === null ? <Unavailable text="Order data" /> : relevantDays.length === 0 ? <p className="text-sm text-farm-muted">No open handoffs in this period.</p> : <ul className="divide-y divide-farm-dark/10">
          {relevantDays.slice(0, 8).map((d) => <li key={d.date} className="py-3">
            <Link href={`/admin/orders/${d.date}`} className="font-semibold text-farm-dark hover:text-farm-green">{d.date === today ? "Today · " : ""}{formatDateShort(d.date)} <span className="text-xs font-normal text-farm-muted">· {d.kitchenCount} {d.kitchenCount === 1 ? "kitchen" : "kitchens"}</span></Link>
            {d.pending.length > 0 && <p className={"mt-1 text-sm " + (d.date < today ? "text-red-800" : "text-farm-dark")}><strong>{d.date < today ? "Overdue pick / pack" : "Pick / pack"}:</strong> {d.pending.join(", ")}</p>}
            {d.receiving.length > 0 && <p className="mt-1 text-sm text-farm-green"><strong>Sent to receiving:</strong> {d.receiving.join(", ")}</p>}
          </li>)}
        </ul>}
        {relevantDays.length > 8 && <Link href="/admin/orders" className="text-sm font-semibold text-farm-green">View {relevantDays.length - 8} more dates →</Link>}
      </section>
      <section className="card p-4" aria-label="Upcoming field harvest estimates">
        <Heading title="Upcoming field harvests" href="/admin/growing" action="Growing overview" />
        <p className="text-sm text-farm-muted mb-3">Estimated first harvest dates through {formatDateShort(horizon)} — not confirmed quantities.</p>
        {harvests === null ? <Unavailable text="Harvest estimates" /> : harvests.length === 0 ? <p className="text-sm text-farm-muted">No new first-harvest estimates in this period.</p> : <ul className="divide-y divide-farm-dark/10">
          {harvests.slice(0, 6).map((h) => <li key={h.id} className="py-3">
            <p className="font-semibold text-farm-dark">{h.label}</p>
            <p className="text-sm text-farm-muted">{h.where ?? "Location not set"} · {formatDateShort(h.date)}</p>
            <p className="text-xs font-semibold mt-1">{h.planned ? "Planned — not planted yet" : "Estimated harvest start"}</p>
          </li>)}
        </ul>}
        {harvests && harvests.length > 6 && <Link href="/admin/crop-plan" className="text-sm font-semibold text-farm-green">View {harvests.length - 6} more estimates →</Link>}
      </section>
    </div>
  );
}
