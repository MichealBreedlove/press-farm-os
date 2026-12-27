import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseFieldLayout, parseYieldRules, toPlantingRow, type CropYieldNumbers, type FieldLayout, type PlantingRow, type YieldRule } from "@/lib/planting-calendar";
import { parseLeaveOff, splitLeftOff } from "./leave-off";
import type { BoxRecord } from "./planter-map";

export const LEAVE_OFF_KEY = "print_leave_off";

/** The words kept off printouts, as typed. Throws when they cannot be read, so nothing prints unfiltered. */
export async function loadLeaveOff(): Promise<string> {
  const { data, error } = await createAdminClient().from("farm_settings").select("value").eq("key", LEAVE_OFF_KEY).maybeSingle();
  if (error) throw new Error(`Could not read ${LEAVE_OFF_KEY}: ${error.message}`);
  return data?.value ?? "";
}

export async function loadPlantingsForPrint(): Promise<{ shown: PlantingRow[]; leftOff: PlantingRow[]; layout: FieldLayout }> {
  const admin = createAdminClient();
  const [words, layout, rows] = await Promise.all([
    loadLeaveOff(),
    admin.from("farm_settings").select("value").eq("key", "field_layout").maybeSingle(),
    admin.from("plantings").select("*").neq("status", "cancelled").order("sow_date").order("id").limit(1000),
  ]);
  if (layout.error) throw new Error(`Could not read the field layout: ${layout.error.message}`);
  if (rows.error) throw new Error(`Could not read plantings: ${rows.error.message}`);
  return { ...splitLeftOff(rows.data.map(toPlantingRow), parseLeaveOff(words)), layout: parseFieldLayout(layout.data?.value) };
}

export async function loadBoxesForPrint(): Promise<BoxRecord[]> {
  // planter_box_* are not in database.ts.
  const { data, error } = await (createAdminClient() as any)
    .from("planter_boxes")
    .select("name, location, size, sort_order, planter_box_plantings(name, lifecycle, status)")
    .eq("is_active", true);
  if (error) throw new Error(`Could not read planter boxes: ${error.message}`);
  type Row = Omit<BoxRecord, "plantings"> & { planter_box_plantings: { name: string; lifecycle: string | null; status: string }[] };
  return (data as Row[]).map(({ planter_box_plantings, ...box }) => ({
    ...box,
    plantings: planter_box_plantings.filter((p) => p.status === "active"),
  }));
}

/** What the yield table is worked out from: the saved rates, and the yield per foot of any crop that has its own. */
export async function loadYieldNumbers(): Promise<{ rules: YieldRule[]; crops: Map<string, CropYieldNumbers> }> {
  const admin = createAdminClient();
  const [rules, items] = await Promise.all([
    admin.from("farm_settings").select("value").eq("key", "yield_estimates").maybeSingle(),
    admin.from("items").select("id, yield_per_row_ft, yield_unit, harvest_window_days").not("yield_per_row_ft", "is", null).limit(1000),
  ]);
  if (rules.error) throw new Error(`Could not read the yield estimates: ${rules.error.message}`);
  if (items.error) throw new Error(`Could not read the crops' own yields: ${items.error.message}`);
  return {
    rules: parseYieldRules(rules.data?.value),
    crops: new Map(items.data.map((i) => [i.id, { ...i, yield_per_row_ft: Number(i.yield_per_row_ft) }])),
  };
}
