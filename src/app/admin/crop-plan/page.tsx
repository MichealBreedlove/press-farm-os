import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/fetch-all";
import { previewOnly } from "@/lib/operations/preview";
import type { Database } from "@/types/database";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatLocation, type TaskPlace } from "@/lib/tasks/location";
import { frostFromSettings, growingFromItem, isPlantingTask, parseFieldLayout, parseGreenhouseRacks, parseGreenhouseRules, parseYieldRules, toPlantingRow } from "@/lib/planting-calendar";
import { DEFAULT_FIELD_LAYOUT } from "@/lib/planting-calendar/layout";
import { parseLeaveOff } from "@/lib/meeting/leave-off";
import { loadBoxCalendar } from "@/lib/planter-beds/server";
import { loadLeaveOff } from "@/lib/meeting/server";
import { loadHarvestRecords, loadOrderedLines, loadPlantingSeedLogs, loadPlantingTaskInfo, loadSeedLots } from "@/lib/planting-calendar/server";
import { windowLabel } from "@/lib/tasks/due";
import { listTaskPeople } from "@/lib/tasks/people";
import { addDaysISO, todayPacific } from "@/lib/utils";
import type { ScheduledSowing } from "./ScheduledSowings";
import { CalendarHead } from "./CalendarHead";
import { PlantingCalendar } from "./PlantingCalendar";
import type { CatalogItem, FieldTask } from "./types";

export const dynamic = "force-dynamic";

/**
 * /admin/crop-plan — the Planting Calendar.
 *
 * One `plantings` row is one sowing of one crop in one place. This page
 * loads them all (the table is small and a calendar spans seasons, so there
 * is no per-year filter) and hands them to PlantingCalendar, which shows them
 * by day (Month), by field row (Rows), by crop (Crops) and as a list. Open sow /
 * transplant / pull-out tasks from the task list ride along for reference —
 * except the ones a planting made itself (`planting_id` set): that step is
 * already on the calendar as the planting's own milestone, so it shows once.
 *
 * Harvest windows entered here are not private to this page:
 * src/lib/forecasting reads them for the admin calendar's Harvest layer, the
 * chef calendar, the forecast email, the weekly update's "incoming" section
 * and the partner report.
 */
export default async function PlantingCalendarPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const admin = createAdminClient();
  const today = todayPacific();

  const [plantingsRes, itemsRes, tasksRes, locationProbe, frostRes, plantingTasks, people, notesRes, seedLots, seedLogs, harvests, leaveOff, traysRes, boxCalendar] = await Promise.all([
    fetchAllRows<Database["public"]["Tables"]["plantings"]["Row"]>((lo,hi)=>admin
      .from("plantings").select("*")
      .order("sow_date", { ascending: false, nullsFirst: true })
      .order("id").range(lo,hi)),
    admin
      .from("items")
      .select(
        "id, name, category, unit_type, recurring_sow_active, days_to_maturity, days_to_maturity_baby, sow_method, indoor_start_weeks, harvest_window_days, yield_per_row_ft, yield_unit, seeds_per_row_ft, seeds_per_cell, plant_family, standard_tasks",
      )
      .eq("is_archived", false)
      .order("name"),
    admin
      .from("farm_tasks")
      .select("id, title, type, due_date, due_kind, source, item_id, location_place, location_quadrant, location_rows")
      .eq("status", "open")
      // No type filter: tasks made on the task form are mostly typed "custom"
      // ("Transplant broccoli when ready"), so isPlantingTask reads the title too.
      .neq("source", "microgreens-auto")
      .is("microgreen_crop_id", null)
      .is("microgreen_batch_id", null)
      .is("planting_id", null)
      .gte("due_date", addDaysISO(today, -30))
      .lte("due_date", addDaysISO(today, 400))
      .order("due_date")
      .limit(300),
    // The row map needs migration 112. Until it runs this select errors and
    // the calendar leaves the quadrant / rows fields out of what it saves.
    admin.from("plantings").select("location_place").limit(1),
    // First / last frost for the band on the timelines; defaults apply until they are saved.
    admin.from("farm_settings").select("key, value").in("key", ["frost_first", "frost_last", "field_layout", "yield_estimates", "greenhouse_rules", "greenhouse_racks"]),
    // The tasks plantings put on the task list, and the people they can go to.
    loadPlantingTaskInfo(admin),
    listTaskPeople(admin),
    // Notes from the field walk: the last six months, kept where they were taken.
    admin
      .from("farm_notes")
      .select("id, date, text, location_quadrant, location_rows, planting_id, photo_urls, task_id")
      .gte("date", addDaysISO(today, -183))
      .order("date", { ascending: false })
      .limit(500),
    // Seed on the shelf a planting can be sown from, and what plantings have already taken (build 5).
    loadSeedLots(admin),
    loadPlantingSeedLogs(admin),
    // What each planting has given so far (none until the table exists).
    loadHarvestRecords(admin),
    // Crops kept off paper (edited on Meeting Documents). Null = unreadable, and then the list does not print.
    loadLeaveOff().then(parseLeaveOff, () => null),
    // Microgreens grow on the same racks as the starts; the ready ones are moved to a rack of their own.
    fetchAllRows<{status:string}>((lo,hi)=>admin.from("microgreen_trays").select("status")
      .in("status", ["soaking", "blackout", "light","harvesting"]).order("id").range(lo,hi)),
    // The planter boxes, on their own tab. Null = unreadable, and the tab says so.
    loadBoxCalendar().catch((err) => {
      console.error("[crop-plan] planter boxes", err);
      return null;
    }),
  ]);

  // Until they are moved into the light, microgreens stand on the bottom shelves.
  const underLights = traysRes.data?.filter((t) => t.status === "light").length ?? 0;
  const holding = traysRes.data.filter(t=>t.status==="harvesting").length;
  const microgreenTrays = !traysRes.error ? { lit: underLights, dark: traysRes.data.length - underLights - holding, holding } : null;
  if (plantingsRes.error) return <main className="mx-auto max-w-lg p-5" role="alert">Could not verify all calendar rows. Reload before checking space or editing a planting.</main>;

  const locationReady = !locationProbe.error;
  const plantings = plantingsRes.data.map(toPlantingRow);
  const fieldLayout=parseFieldLayout(frostRes.data?.find(r=>r.key==="field_layout")?.value);

  // What the kitchens ordered of the calendar's crops over the last eight
  // weeks, to set the expected weeks against (Crops view, "Expected by week").
  const ordersSpan = { start: addDaysISO(today, -55), end: today };
  const orders = await loadOrderedLines(
    admin,
    plantings.flatMap((p) => (p.item_id && p.status !== "cancelled" ? [p.item_id] : [])),
    ordersSpan,
  );

  const items: CatalogItem[] = (itemsRes.data ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    unit_type: i.unit_type,
    recurring_sow_active: i.recurring_sow_active === true,
    ...growingFromItem(i),
  }));

  // Sowings the nightly schedule expects that are not confirmed yet. They are
  // kept OFF the calendar (and so away from chefs) until Micheal presses Sowed.
  const scheduledTaskIds = new Set<string>();
  const scheduledSowings: ScheduledSowing[] = (tasksRes.data ?? []).flatMap((t) => {
    if (t.source !== "recurring-item" || t.type !== "sow" || !t.item_id || t.due_date > addDaysISO(today, 30)) return [];
    const item = itemsRes.data?.find((i) => i.id === t.item_id);
    if (!item) return [];
    scheduledTaskIds.add(t.id);
    return [
      {
        taskId: t.id,
        crop: item.name,
        due: t.due_date,
        where: formatLocation({ location_place: t.location_place as TaskPlace | null, location_quadrant: t.location_quadrant, location_rows: t.location_rows }),
        readyAbout: item.days_to_maturity && item.days_to_maturity >= 18 ? addDaysISO(t.due_date, item.days_to_maturity) : null,
      },
    ];
  });

  const fieldTasks: FieldTask[] = (tasksRes.data ?? []).filter((t) => isPlantingTask(t) && !scheduledTaskIds.has(t.id)).map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    due_date: t.due_date,
    window: windowLabel(t),
    where: formatLocation({
      location_place: t.location_place as TaskPlace | null,
      location_quadrant: t.location_quadrant,
      location_rows: t.location_rows,
    }),
  }));

  const liveCount = plantings.filter((p) => p.status !== "cancelled" && p.status !== "terminated").length;

  return (
    <main className="pb-24">
      <CalendarHead liveCount={liveCount} />
      <PlantingCalendar
        initialPlantings={plantings}
        items={items}
        fieldTasks={fieldTasks}
        plantingTasks={plantingTasks}
        people={people}
        rowNotes={(notesRes.data ?? []).filter((n) => n.location_quadrant !== null || n.planting_id !== null)}
        orders={orders}
        ordersSpan={ordersSpan}
        seedLots={seedLots}
        seedLogs={seedLogs}
        harvests={harvests}
        scheduledSowings={scheduledSowings}
        todayIso={today}
        frost={frostFromSettings(frostRes.data)}
        layout={fieldLayout}
        measuredForStarts={fieldLayout!==DEFAULT_FIELD_LAYOUT}
        yieldRules={parseYieldRules(frostRes.data?.find((r) => r.key === "yield_estimates")?.value)}
        greenhouseRules={parseGreenhouseRules(frostRes.data?.find((r) => r.key === "greenhouse_rules")?.value)}
        greenhouseRacks={parseGreenhouseRacks(frostRes.data?.find((r) => r.key === "greenhouse_racks")?.value)}
        microgreenTrays={microgreenTrays}
        rackPractice={previewOnly()}
        locationReady={locationReady}
        boxCalendar={boxCalendar}
        leaveOff={leaveOff}
      />
    </main>
  );
}
