import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { EditorialHero } from "@/components/shared/EditorialHero";
import { GrowingTabs } from "@/components/admin/GrowingTabs";
import { formatLocation, type TaskPlace } from "@/lib/tasks/location";
import { frostFromSettings, isPlantingTask, parseFieldLayout } from "@/lib/planting-calendar";
import type { PlantingRow } from "@/lib/planting-calendar";
import { addDaysISO, todayPacific } from "@/lib/utils";
import { CropRecommendations } from "./CropRecommendations";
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
 * transplant / pull-out tasks from the task list ride along for reference.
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

  const [plantingsRes, itemsRes, tasksRes, locationProbe, frostRes] = await Promise.all([
    admin
      .from("plantings")
      .select("*")
      .order("sow_date", { ascending: false, nullsFirst: true })
      .order("id")
      .limit(1000),
    admin
      .from("items")
      .select("id, name, category, days_to_maturity, sow_method, indoor_start_weeks")
      .eq("is_archived", false)
      .order("name"),
    admin
      .from("farm_tasks")
      .select("id, title, type, due_date, location_place, location_quadrant, location_rows")
      .eq("status", "open")
      // No type filter: tasks made on the task form are mostly typed "custom"
      // ("Transplant broccoli when ready"), so isPlantingTask reads the title too.
      .neq("source", "microgreens-auto")
      .is("microgreen_crop_id", null)
      .is("microgreen_batch_id", null)
      .gte("due_date", addDaysISO(today, -30))
      .lte("due_date", addDaysISO(today, 400))
      .order("due_date")
      .limit(300),
    // The row map needs migration 112. Until it runs this select errors and
    // the calendar leaves the quadrant / rows fields out of what it saves.
    admin.from("plantings").select("location_place").limit(1),
    // First / last frost for the band on the timelines; defaults apply until they are saved.
    admin.from("farm_settings").select("key, value").in("key", ["frost_first", "frost_last", "field_layout"]),
  ]);

  const locationReady = !locationProbe.error;
  const plantings = (plantingsRes.data ?? []).map(
    (p): PlantingRow => ({
      id: p.id,
      crop_name: p.crop_name,
      variety: p.variety,
      category: p.category,
      item_id: p.item_id,
      status: p.status,
      planting_stock: p.planting_stock,
      sow_date: p.sow_date,
      transplant_date: p.transplant_date,
      harvest_start: p.harvest_start,
      harvest_end: p.harvest_end,
      termination_date: p.termination_date,
      days_to_maturity: p.days_to_maturity,
      quantity: p.quantity,
      quantity_unit: p.quantity_unit,
      location: p.location,
      location_place: p.location_place ?? null,
      location_quadrant: p.location_quadrant ?? null,
      location_rows: p.location_rows ?? null,
      notes: p.notes,
    }),
  );

  const items: CatalogItem[] = (itemsRes.data ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    days_to_maturity: i.days_to_maturity,
    sow_method: i.sow_method,
    indoor_start_weeks: i.indoor_start_weeks,
  }));

  const fieldTasks: FieldTask[] = (tasksRes.data ?? []).filter(isPlantingTask).map((t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    due_date: t.due_date,
    where: formatLocation({
      location_place: t.location_place as TaskPlace | null,
      location_quadrant: t.location_quadrant,
      location_rows: t.location_rows,
    }),
  }));

  const liveCount = plantings.filter((p) => p.status !== "cancelled" && p.status !== "terminated").length;

  return (
    <main className="pb-24">
      <header className="page-header">
        <h1 className="page-title">Planting Calendar</h1>
      </header>
      <EditorialHero
        eyebrow="Growing"
        title="Planting Calendar"
        subtitle={
          liveCount > 0
            ? `${liveCount} planting${liveCount === 1 ? "" : "s"} planned or in the ground — by day, by row, by crop`
            : "Plan every sowing and track it to harvest — by day, by row, by crop"
        }
        flower="squash-bud"
        backHref="/admin/growing"
      />
      <GrowingTabs active="crop-plan" />
      <PlantingCalendar
        initialPlantings={plantings}
        items={items}
        fieldTasks={fieldTasks}
        todayIso={today}
        frost={frostFromSettings(frostRes.data)}
        layout={parseFieldLayout(frostRes.data?.find((r) => r.key === "field_layout")?.value)}
        locationReady={locationReady}
      />
      <CropRecommendations />
    </main>
  );
}
