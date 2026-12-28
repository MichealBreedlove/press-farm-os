import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";
import { toBoxPlanting, type BoxPlanting, type CalendarBox } from "./calendar";
import {
  firstSeriesForRestaurant,
  groupPlanterBeds,
  type PlanterBedGroup,
} from "./group";

/**
 * Server-only loader for the chef-facing "In the Planter Beds" list on the
 * order sheet. The planter_box_* tables are admin-only RLS, so this reads
 * through the service-role client and returns names + box numbers only —
 * never the internal notes or production-value figures. Best-effort: any
 * failure returns [] so the banner stays empty and never blocks an order flow
 * (mirrors getReadyMicrogreens). Used by /order + /events/order.
 */
export async function getPlanterBedsForOrder(
  restaurantSlug?: string | null,
): Promise<PlanterBedGroup[]> {
  try {
    const admin = createAdminClient();
    const { data } = await (admin as any)
      .from("planter_box_plantings")
      .select("name, seasonal_months, planter_boxes(name, is_active)")
      .eq("status", "active");
    const rows = ((data ?? []) as any[])
      .filter((r) => r.planter_boxes?.name && r.planter_boxes?.is_active !== false)
      .map((r) => ({
        name: r.name as string,
        box: r.planter_boxes.name as string,
        seasonalMonths: (r.seasonal_months ?? []) as number[],
      }));
    const month = Number(todayPacific().slice(5, 7));
    return groupPlanterBeds(rows, {
      month,
      firstSeries: firstSeriesForRestaurant(restaurantSlug),
    });
  } catch {
    return [];
  }
}

export interface BoxCalendarData {
  boxes: CalendarBox[];
  plantings: BoxPlanting[];
}

/** Every box in use and everything planted or planned in it, for the Planting Calendar (admin only). Throws when it cannot be read. */
export async function loadBoxCalendar(): Promise<BoxCalendarData> {
  // planter_box_* are not in database.ts.
  const { data, error } = await (createAdminClient() as any)
    .from("planter_boxes")
    .select("id, name, size, sort_order, planter_box_plantings(*)")
    .eq("is_active", true);
  if (error) throw new Error(`Could not read planter boxes: ${error.message}`);
  type Row = CalendarBox & { planter_box_plantings: Record<string, unknown>[] | null };
  const rows = data as Row[];
  return {
    boxes: rows.map(({ id, name, size, sort_order }) => ({ id, name, size, sort_order })),
    plantings: rows.flatMap((b) => (b.planter_box_plantings ?? []).map(toBoxPlanting)),
  };
}
