import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetch-all";
import { addDays } from "@/lib/forecasting/dates";
import { DEFAULT_FIELD_LAYOUT, parseFieldLayout } from "@/lib/planting-calendar/layout";
import { todayPacific } from "@/lib/utils";
import { isMeasuredPick } from "@/lib/yield-capture/measurement";
import type { Field, Places, Box, BoxCrop, Tray, History, Pick } from "./places";

const columns = "id,crop_name,variety,location,location_place,location_quadrant,location_rows,sow_date,transplant_date,harvest_start,harvest_end,termination_date,status";
type TrayRecord = Tray & { id: string; batch: { planned_harvest_date: string; crop: { name: string; variety: string | null } } };
type Harvest = {
  field: Field; harvested_on: string; quantity: number; unit: string; source: string; notes: string | null;
};
type TrayPick = { tray_id: string; harvested_at: string; yield_oz: number; unit: string };

// Include finished rows. A checked order is not a yield measurement. Strip notes
// before sending anything to the client, including the marker on measured picks.
export function historyForMap(records: Harvest[]): History[] {
  const grouped = new Map<string, History>();
  for (const h of records) {
    if (!h.field || (h.source !== "manual" && !isMeasuredPick(h)) || !(h.quantity > 0) || !h.unit) continue;
    const group = grouped.get(h.field.id) ?? { field: h.field, picks: [] };
    group.picks.push({ day: h.harvested_on, quantity: h.quantity, unit: h.unit });
    grouped.set(h.field.id, group);
  }
  return [...grouped.values()];
}

export async function loadPlaces(db: ReturnType<typeof createAdminClient>, farmId: string, today: string): Promise<Places> {
  const admin = db as any;
  const since = addDays(today,-364);
  const [fields,boxes,crops,trays,layout,history,cuts] = await Promise.all([
    fetchAllRows<Field>((lo,hi) => admin.from("plantings")
      .select(columns)
      .eq("farm_id",farmId).in("status",["planned","planted","growing","harvesting"])
      .or("termination_date.is.null,termination_date.gte." + today)
      .order("harvest_start").order("id").range(lo,hi)),
    fetchAllRows<Box>((lo,hi) => admin.from("planter_boxes").select("id,name,location,size")
      .eq("farm_id",farmId).eq("is_active",true).order("sort_order").order("id").range(lo,hi)),
    fetchAllRows<BoxCrop>((lo,hi) => admin.from("planter_box_plantings").select("id,box_id,name,planted_date,end_date")
      .eq("status","active").or("planted_date.is.null,planted_date.lte." + today)
      .or("end_date.is.null,end_date.gte." + today).order("id").range(lo,hi)),
    fetchAllRows<TrayRecord>((lo,hi) => admin.from("microgreen_trays")
      .select("id,tray_label,status,location,sow_date,batch:microgreen_batches!inner(planned_harvest_date,crop:microgreen_crops!inner(name,variety))")
      .eq("batch.crop.farm_id",farmId)
      .is("terminated_at",null).not("status","in","(terminated,lost)").lte("sow_date",today).order("id").range(lo,hi)),
    admin.from("farm_settings").select("value").eq("key","field_layout").maybeSingle(),
    fetchAllRows<Harvest>((lo,hi) => admin.from("planting_harvests")
      .select("id,quantity,unit,harvested_on,source,notes,field:plantings!inner(" + columns + ")")
      .eq("farm_id",farmId).eq("field.farm_id",farmId)
      .gte("harvested_on",since).lte("harvested_on",today).order("harvested_on",{ascending:false}).order("id").range(lo,hi)),
    fetchAllRows<TrayPick>((lo,hi) => admin.from("microgreen_harvests")
      .select("id,tray_id,harvested_at,yield_oz,unit,tray:microgreen_trays!inner(id)")
      .is("tray.terminated_at",null).gte("harvested_at",since).order("harvested_at",{ascending:false}).order("id").range(lo,hi)),
  ]);
  if ([fields,boxes,crops,trays].some(r => r.error)) throw new Error("Incomplete location data");
  const own = new Set(boxes.data.map(b => b.id));
  const shape = parseFieldLayout(layout.data?.value);
  const trayPicks = new Map<string,Pick[]>();
  for (const c of cuts.data) {
    const day = todayPacific(new Date(c.harvested_at));
    if (day < since || day > today || !(c.yield_oz > 0)) continue;
    const entries = trayPicks.get(c.tray_id) ?? [];
    entries.push({ day, quantity:c.yield_oz, unit:c.unit });
    trayPicks.set(c.tray_id,entries);
  }
  return {
    fields: fields.data, boxes: boxes.data, boxCrops: crops.data.filter(c => own.has(c.box_id)),
    trays: trays.data.map(({ batch, ...tray }) => ({
      ...tray, crop:[batch.crop.name,batch.crop.variety].filter(Boolean).join(" · "),
      harvest:batch.planned_harvest_date, picks:cuts.error ? null : trayPicks.get(tray.id) ?? [],
    })),
    layout:layout.error || shape === DEFAULT_FIELD_LAYOUT ? null : shape,
    history:history.error ? null : historyForMap(history.data),
  };
}
