import { AdminSections } from "@/components/admin/AdminSections";
import { filters, sectionFor, type SectionProps } from "@/lib/admin-workspaces";
import MapView from "@/app/admin/field-guide/View";
import IrrigationView from "@/app/admin/operations/irrigation/View";
import OperationsView from "@/app/admin/operations/View";
import PlanningView from "@/app/admin/planning/View";
import ForecastsView from "@/app/admin/forecast-review/View";
import OutlookView from "@/app/admin/farm-plan/View";
import ProduceView from "@/app/admin/produce/View";
import CountsView from "@/app/admin/reconciliation/View";
import SuppliesView from "@/app/admin/supplies/View";
import { requireAdmin } from "@/lib/api-auth";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { HarvestBuckets } from "@/components/admin/HarvestBuckets";
import { getAvailabilityBuckets } from "@/lib/forecasting";
import { TRAY_STATUS_LABELS, TRAY_STATUS_COLORS } from "@/lib/microgreens/constants";
import { hasTrayStage } from "@/lib/planting-calendar";
import { growingOverview } from "@/lib/planting-calendar/overview";
import { SEEDS_ENABLED } from "@/lib/constants";
import { formatDateShort, todayPacific, cn } from "@/lib/utils";
import type { MicrogreenTrayStatus } from "@/types/database";

// Render only the selected view. Each keeps its own access check and data reads.
export default async function GrowingPage({ searchParams }: SectionProps) {
  const query = await searchParams;
  const { view } = sectionFor("growing", query);
  const params = filters(query);

  function content() {
    switch (view.id) {
      case "map": return <MapView />;
      case "irrigation": return <IrrigationView />;
      case "operations": return <OperationsView searchParams={params} key={String(query.panel ?? "")} />;
      case "planning": return <PlanningView searchParams={params} />;
      case "forecasts": return <ForecastsView />;
      case "outlook": return <OutlookView />;
      case "produce": return <ProduceView />;
      case "counts": return <CountsView />;
      case "supplies": return <SuppliesView searchParams={params} key={String(query.view ?? "")} />;
      default: return <GrowingOverview />;
    }
  }

  return <>
    <header className="page-header print-hide print:hidden">
      <h1 className="page-title">Growing</h1>
    </header>
    <AdminSections name="growing" active={view.id} query={query} />
    {content()}
  </>;
}

export const dynamic = "force-dynamic";

const PLANTING_STATUS_CLASS: Record<string, string> = {
  planned: "badge-blue",
  planted: "badge-green",
  growing: "badge-green",
  harvesting: "badge-gold",
  terminated: "badge-gray",
  cancelled: "badge-red",
};

const IN_FLIGHT: MicrogreenTrayStatus[] = ["soaking", "blackout", "light", "harvesting"];

async function GrowingOverview() {
  const supabase = await createClient();
  const auth = await requireAdmin(supabase);
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const admin = createAdminClient() as any;
  const today = todayPacific();
  const season = Number(today.slice(0, 4));

  const [
    { data: plantings, error: plantingsError },
    { data: boxes },
    { data: trays },
    { count: cropCount },
    seeds,
    buckets,
  ] = await Promise.all([
    admin
      .from("plantings")
      .select("id, crop_name, variety, status, location, harvest_start, harvest_end, sow_date, transplant_date, items(name)")
      // The season is the year a planting was sown; a November sowing is still
      // in the ground the next January, so last year's rows stay in view.
      .gte("season", season - 1)
      .order("harvest_start", { ascending: true, nullsFirst: false })
      .limit(400),
    admin.from("planter_boxes").select("id, name, is_active, planter_box_plantings(id, end_date, status)").limit(200),
    admin.from("microgreen_trays").select("id, status").limit(1000),
    admin.from("microgreen_crops").select("id", { count: "exact", head: true }).eq("is_active", true),
    SEEDS_ENABLED
      ? admin.from("seeds_with_on_hand").select("id, status, is_low").limit(1000)
      : Promise.resolve({ data: [] as any[] }),
    getAvailabilityBuckets(today).catch(() => null),
  ]);

  // ── Field plantings ────────────────────────────────────────────────
  const rows = (plantings ?? []) as any[];
  const { planned, established, harvesting, expectedNow, comingSoon: upcoming } = growingOverview(rows as { id: string; status: string | null; harvest_start: string | null; harvest_end: string | null; crop_name: string; variety: string | null; location: string | null; items?: { name?: string }; sow_date: string | null }[], today);
  const inHarvest = [...harvesting, ...expectedNow];
  const comingSoon = upcoming.slice(0, 6);
  const plannedCount = planned.length;

  // ── Planter boxes ──────────────────────────────────────────────────
  const boxRows = (boxes ?? []) as any[];
  const activeBoxes = boxRows.filter((b) => b.is_active !== false);
  const livePlantings = boxRows.reduce(
    (s, b) => s + (b.planter_box_plantings ?? []).filter((p: any) => p.status !== "planned" && (!p.end_date || p.end_date >= today)).length,
    0,
  );

  // ── Microgreens ────────────────────────────────────────────────────
  const trayRows = (trays ?? []) as { status: MicrogreenTrayStatus }[];
  const trayByStatus = IN_FLIGHT.map((s) => ({ status: s, n: trayRows.filter((t) => t.status === s).length }));
  const traysInFlight = trayByStatus.reduce((s, x) => s + x.n, 0);

  // ── Seeds ──────────────────────────────────────────────────────────
  const seedRows = ((seeds as any)?.data ?? []) as { status: string; is_low: boolean | null }[];
  const seedsActive = seedRows.filter((s) => s.status === "active").length;
  const seedsLow = seedRows.filter((s) => s.status === "active" && s.is_low).length;

  // ── Greenhouse: the next days something is sown in trays ───────────
  const sowDays = Array.from(new Set(planned.flatMap((p) => {
    const row = rows.find((r) => r.id === p.id);
    return row && hasTrayStage(row) && row.sow_date >= today ? [row.sow_date as string] : [];
  }))).sort();

  const cards: { href: string; title: string; stat: string; caption: string; flower: string; warn?: boolean }[] = [
    {
      href: "/admin/crop-plan",
      title: "Planting Calendar",
      stat: plantingsError ? "—" : `${established.length}`,
      caption: plantingsError ? "Unavailable — open calendar to retry" : `established · ${plannedCount} planned separately`,
      flower: "squash-bud",
    },
    {
      href: "/admin/crop-plan?view=greenhouse",
      title: "Greenhouse",
      stat: sowDays[0] ? formatDateShort(sowDays[0]) : "—",
      caption: plantingsError ? "Unavailable — open calendar to retry" : sowDays[0] ? `next tray sowing · ${sowDays.length} sowing days planned` : "no tray sowings planned",
      flower: "thai-basil",
    },
    {
      href: "/admin/planter-boxes",
      title: "Planter Boxes",
      stat: `${activeBoxes.length}`,
      caption: `box${activeBoxes.length === 1 ? "" : "es"} · ${livePlantings} live planting${livePlantings === 1 ? "" : "s"}`,
      flower: "rosemary",
    },
    ...(SEEDS_ENABLED
      ? [
          {
            href: "/admin/seeds",
            title: "Seeds",
            stat: `${seedsActive}`,
            caption: seedsLow > 0 ? `active · ${seedsLow} running low` : "active packets",
            flower: "calendula",
            warn: seedsLow > 0,
          },
        ]
      : []),
    {
      href: "/admin/microgreens",
      title: "Microgreens",
      stat: `${traysInFlight}`,
      caption: `tray${traysInFlight === 1 ? "" : "s"} in flight · ${cropCount ?? 0} active crop${(cropCount ?? 0) === 1 ? "" : "s"}`,
      flower: "dill",
    },
  ];

  return (
    <main className="pb-24">
      <div className="px-4 py-4 max-w-3xl mx-auto space-y-5">
        {plantingsError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">Field planting data did not load. Refresh before relying on the counts.</p>}
        {!plantingsError && <section aria-label="Field planting status" className="grid grid-cols-3 gap-2">
          {[
            { n: plannedCount, label: "Planned", note: "Not planted yet" },
            { n: established.length, label: "Established", note: "Planted or growing" },
            { n: harvesting.length, label: "Harvesting", note: "Marked by the farm" },
          ].map((stat) => <div key={stat.label} className="card p-3"><p className="text-2xl font-bold text-farm-green tabular-nums">{stat.n}</p><p className="text-sm font-semibold">{stat.label}</p><p className="text-xs text-farm-muted">{stat.note}</p></div>)}
        </section>}
        {/* Area cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {cards.map((c) => (
            <Link key={c.href} href={c.href} className="card-interactive p-4 relative overflow-hidden min-h-[96px]">
              <Image
                width={80} height={80}
                src={`/assets/pressfarm/flowers/${c.flower}.png`}
                alt=""
                aria-hidden="true"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-20 h-20 opacity-20 pointer-events-none"
              />
              <p className="text-xs text-farm-muted relative">{c.title}</p>
              <p className={cn("text-2xl font-bold mt-1 relative", c.warn ? "text-pf-master-orange" : "text-farm-green")}>{c.stat}</p>
              <p className="text-[11px] text-farm-muted mt-1 relative leading-snug pr-14">{c.caption}</p>
            </Link>
          ))}
        </section>

        {/* In harvest now */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold">Harvesting &amp; estimated ready now</h3>
            <Link href="/admin/crop-plan" className="text-xs font-medium text-farm-green hover:underline">
              Planting calendar →
            </Link>
          </div>
          {!plantingsError && <p className="mb-2 text-sm text-farm-muted">{harvesting.length} marked harvesting · {expectedNow.length} estimated ready</p>}
          {inHarvest.length === 0 ? (
            <p className="text-sm text-farm-muted/80 italic px-1">No established field plantings are marked harvesting or within their estimated harvest window today.</p>
          ) : (
            <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
              {inHarvest.map((p) => (
                <li key={p.id} className="px-4 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-farm-dark truncate">
                      {p.items?.name ?? p.crop_name}
                      {p.variety && <span className="text-farm-muted font-normal"> · {p.variety}</span>}
                    </p>
                    <p className="text-[11px] text-farm-muted mt-0.5">
                      {p.location ?? "Location not listed"}
                      {p.harvest_end && ` · through ${formatDateShort(p.harvest_end)}`}
                    </p>
                  </div>
                  <span className={PLANTING_STATUS_CLASS[p.status ?? ""] ?? "badge-gray"}>{p.status === "harvesting" ? "Harvesting" : "Estimated ready"}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Coming soon */}
        {comingSoon.length > 0 && (
          <section>
            <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold mb-3">Expected harvests next</h3>
            <ul className="bg-white rounded-2xl border border-farm-dark/5 shadow-sm divide-y divide-farm-dark/5 overflow-hidden">
              {comingSoon.map((p) => (
                <li key={p.id} className="px-4 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-farm-dark truncate">{p.items?.name ?? p.crop_name}</p>
                    <p className="text-[11px] text-farm-muted mt-0.5">{p.location ?? "Location not listed"}</p>
                  </div>
                  <span className="text-xs text-farm-dark tabular-nums">{p.harvest_start && formatDateShort(p.harvest_start)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {plannedCount > 0 && <section className="card p-4">
          <h3 className="text-base font-semibold">Planned plantings · {plannedCount}</h3>
          <p className="text-sm text-farm-muted mt-1">These are not yet established crops. Review sowing dates and locations in the planting calendar.</p>
          <Link href="/admin/crop-plan" className="mt-3 min-h-[44px] inline-flex items-center text-sm font-semibold text-farm-green underline">Review planting plan →</Link>
        </section>}
        {/* Microgreens rack */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold">Microgreens rack</h3>
            <Link href="/admin/microgreens/trays" className="text-xs font-medium text-farm-green hover:underline">
              Trays →
            </Link>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {trayByStatus.map((t) => (
              <Link
                key={t.status}
                href={`/admin/microgreens/trays?status=${t.status}`}
                className="card p-3 text-center hover:border-farm-green/40 transition-colors"
              >
                <p className="text-xl font-bold text-farm-dark tabular-nums">{t.n}</p>
                <span className={cn("mt-1 inline-block", TRAY_STATUS_COLORS[t.status])}>{TRAY_STATUS_LABELS[t.status]}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Projected availability — same buckets the calendar shows */}
        {buckets && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[11px] tracking-[0.18em] uppercase text-farm-muted font-semibold">Projected availability</h3>
              <Link href="/admin/calendar" className="text-xs font-medium text-farm-green hover:underline">
                Calendar →
              </Link>
            </div>
            <HarvestBuckets buckets={buckets} />
          </section>
        )}
      </div>
    </main>
  );
}
