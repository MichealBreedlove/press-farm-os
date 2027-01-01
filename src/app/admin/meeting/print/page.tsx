import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarSheets } from "@/components/meeting/CalendarSheets";
import { FarmMapSheets } from "@/components/meeting/FarmMapSheets";
import { PlanterSheets } from "@/components/meeting/PlanterSheets";
import { YieldSheets } from "@/components/meeting/YieldSheets";
import { SheetPrintStyle } from "@/components/meeting/Sheet";
import { AutoPrint } from "@/components/shared/AutoPrint";
import { PrintButton } from "@/components/shared/PrintButton";
import { requireAdmin } from "@/lib/api-auth";
import { boxCalendarPages, calendarPages, defaultYear, isDated } from "@/lib/meeting/calendar-sheet";
import { parseSheetKeys, sheetHref } from "@/lib/meeting/docs";
import { farmMap, summerDay } from "@/lib/meeting/farm-map";
import { planterMap } from "@/lib/meeting/planter-map";
import { loadBoxesForPrint, loadPlantingsForPrint, loadYieldNumbers } from "@/lib/meeting/server";
import { plantingLabel, plantingWhereShort, plantingYields, yieldTable, type PlantingRow } from "@/lib/planting-calendar";
import { loadBoxCalendar } from "@/lib/planter-beds/server";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";

export const dynamic = "force-dynamic";

const nameList = (list: PlantingRow[]) =>
  list.map((p) => [plantingLabel(p), plantingWhereShort(p)].filter(Boolean).join(", ")).join("; ");

/**
 * /admin/meeting/print?doc=farm-map,planter-boxes,planting-calendar — the
 * meeting documents that are drawn from live data, one landscape page each.
 * With ?print=1 the print window opens by itself.
 */
export default async function MeetingPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ doc?: string | string[]; year?: string; map?: string }>;
}) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const params = await searchParams;
  const docs = parseSheetKeys(params.doc);
  if (docs.length === 0) redirect("/admin/reports?section=meeting");

  const today = todayPacific();
  const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const asOf = dayText(today);
  const mapDay = params.map === "summer" ? summerDay(today) : undefined;
  const thisYear = Number(today.slice(0, 4));
  const asked = Number(params.year);
  const year = Number.isInteger(asked) && asked >= 2024 && asked <= thisYear + 3 ? asked : defaultYear(today);

  const showsPlantings = docs.includes("farm-map") || docs.includes("planting-calendar");
  const loaded = await Promise.all([
    showsPlantings ? loadPlantingsForPrint() : null,
    docs.includes("planter-boxes") ? loadBoxesForPrint() : null,
    docs.includes("planting-calendar") ? loadYieldNumbers() : null,
    docs.includes("planting-calendar") ? loadBoxCalendar() : null,
  ]).catch((err) => {
    console.error("[meeting/print]", err);
    return null;
  });
  if (!loaded) {
    return (
      <main className="mx-auto max-w-lg space-y-3 p-6">
        <h1 className="page-title">Meeting documents</h1>
        <p role="alert">Some records could not be read, so nothing was drawn. Refresh to try again.</p>
        <Link href="/admin/reports?section=meeting" className="inline-flex min-h-[44px] items-center text-farm-green underline">Back to Meeting documents</Link>
      </main>
    );
  }
  const [field, boxes, numbers, boxCalendar] = loaded;
  // The calendar shows every planting, the same as the one on screen; the leave-off list is for the farm map.
  const all = field ? [...field.shown, ...field.leftOff] : [];
  const yields = field && numbers ? plantingYields(all, { ...numbers, layout: field.layout, all }) : undefined;
  const undated = docs.includes("planting-calendar") ? all.filter((p) => !isDated(p)) : [];

  return (
    <main className="min-h-screen">
      <SheetPrintStyle />
      <h1 className="sr-only">Meeting documents to print</h1>
      <div className="meeting-sheets mx-auto max-w-5xl space-y-4 px-4 py-4">
        <div className="print-hide space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/admin/reports?section=meeting" className="inline-flex min-h-[44px] items-center text-sm text-farm-green">← Meeting documents</Link>
            <PrintButton />
          </div>
          {docs.includes("planting-calendar") && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-farm-muted">Year</span>
              {[thisYear, thisYear + 1, thisYear + 2].map((y) => (
                <Link
                  key={y}
                  href={`${sheetHref(...docs)}&year=${y}`}
                  aria-current={y === year ? "page" : undefined}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-4 ${y === year ? "border-farm-green bg-farm-green text-white" : "border-farm-dark/20 bg-white text-farm-dark"}`}
                >
                  {y}
                </Link>
              ))}
            </div>
          )}
          {docs.includes("farm-map") && field && field.leftOff.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Not named on the farm map: {nameList(field.leftOff)}. Change this on the Meeting documents page.
            </p>
          )}
          {undated.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Not on the calendar because they have no dates: {nameList(undated)}.
            </p>
          )}
        </div>
        {docs.includes("farm-map") && field && <FarmMapSheets map={farmMap(field.shown, field.leftOff, field.layout, mapDay)} asOf={asOf} planFor={mapDay && dayText(mapDay)} />}
        {docs.includes("planter-boxes") && boxes && <PlanterSheets map={planterMap(boxes)} asOf={asOf} />}
        {boxCalendar && field && <CalendarSheets pages={[...calendarPages(all, field.layout, year, yields, field.greenhouseRules), ...boxCalendarPages(boxCalendar.boxes, boxCalendar.plantings, year, today)]} year={year} asOf={asOf} />}
        {field && numbers && (
          <YieldSheets
            table={yieldTable(all, { ...numbers, layout: field.layout, year, all })}
            year={year}
            asOf={asOf}
          />
        )}
      </div>
      {/* This page has its own way back, so the one AutoPrint offers is not shown. */}
      <div className="hidden"><AutoPrint /></div>
    </main>
  );
}
