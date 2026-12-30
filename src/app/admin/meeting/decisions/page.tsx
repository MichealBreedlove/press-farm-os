import Link from "next/link";
import { redirect } from "next/navigation";
import { AutoPrint } from "@/components/shared/AutoPrint";
import { requireAdmin } from "@/lib/api-auth";
import { defaultYear } from "@/lib/meeting/calendar-sheet";
import { decisionGroups, decisionName, decisionNotes, DECISION_SPLIT_KEY, DECISIONS_KEY, parseDecisions, parseSplitCrops } from "@/lib/meeting/crop-decisions";
import { loadPlantingsForPrint, loadYieldNumbers } from "@/lib/meeting/server";
import { yieldTable } from "@/lib/planting-calendar";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { todayPacific } from "@/lib/utils";
import { CropDecisions } from "./CropDecisions";

export const dynamic = "force-dynamic";

async function load(year: number) {
  const [field, numbers, settings] = await Promise.all([
    loadPlantingsForPrint(),
    loadYieldNumbers(),
    createAdminClient().from("farm_settings").select("key, value").in("key", [DECISIONS_KEY, DECISION_SPLIT_KEY]),
  ]);
  if (settings.error) throw settings.error;
  const setting = (key: string) => settings.data.find((s) => s.key === key)?.value;
  const split = parseSplitCrops(setting(DECISION_SPLIT_KEY));
  // Every planting, the same as the planting calendar and its yield table.
  const all = [...field.shown, ...field.leftOff];
  const table = yieldTable(all, { ...numbers, layout: field.layout, year, all, nameOf: (p) => decisionName(p, split), withBackups: true });
  return { groups: decisionGroups(table), notes: decisionNotes(table), answers: parseDecisions(setting(DECISIONS_KEY))[year] ?? {} };
}

/** /admin/meeting/decisions — each crop in each season with its estimated yield, and whether it is wanted. */
export default async function CropDecisionsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) redirect(auth.response.status === 401 ? "/login" : "/order");

  const today = todayPacific();
  const thisYear = Number(today.slice(0, 4));
  const years = [thisYear, thisYear + 1, thisYear + 2];
  const asked = Number((await searchParams).year);
  const year = years.includes(asked) ? asked : defaultYear(today);
  const asOf = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const sheet = await load(year).catch((err) => {
    console.error("[meeting/decisions]", err);
    return null;
  });

  return (
    <main className="min-h-screen pb-24">
      <div className="print-hide mx-auto max-w-3xl px-4 pt-4">
        <Link href="/admin/reports?section=meeting" className="inline-flex min-h-[44px] items-center text-sm text-farm-green">← Meeting documents</Link>
        <h1 className="page-title">Crop decisions</h1>
        <div className="my-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-farm-muted">Year</span>
          {years.map((y) => (
            <Link
              key={y}
              href={`/admin/meeting/decisions?year=${y}`}
              aria-current={y === year ? "page" : undefined}
              className={`inline-flex min-h-[44px] items-center rounded-full border px-4 ${y === year ? "border-farm-green bg-farm-green text-white" : "border-farm-dark/20 bg-white text-farm-dark"}`}
            >
              {y}
            </Link>
          ))}
        </div>
        {!sheet && <p role="alert">Some records could not be read, so nothing is shown. Refresh to try again.</p>}
        {sheet?.groups.length === 0 && <p>Nothing is on the planting calendar for {year} yet.</p>}
      </div>
      {sheet && sheet.groups.length > 0 && (
        <>
          <CropDecisions key={year} groups={sheet.groups} startAnswers={sheet.answers} notes={sheet.notes} year={year} asOf={asOf} />
          <div className="hidden"><AutoPrint /></div>
        </>
      )}
    </main>
  );
}
