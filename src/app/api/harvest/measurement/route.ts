import { NextResponse } from "next/server";
import { requireRole } from "@/lib/api-auth";
import { previewOnly } from "@/lib/operations/preview";
import { isIsoDate, plantingWhere } from "@/lib/planting-calendar/compute";
import { isInHarvestOn } from "@/lib/planting-calendar/harvest-record";
import { toPlantingRow } from "@/lib/planting-calendar/row";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { MEASURED_PICK, isMeasuredPick, validAmount, type Measurement } from "@/lib/yield-capture/measurement";

type Line = {
  quantity_requested: number; menu_section: string | null; picked_at: string | null;
  is_shorted: boolean | null; updated_at: string;
  orders: { delivery_date: string; event_date: string | null; status: string; restaurant_id: string;
    restaurants: { farm_id: string; slug: string } };
  availability_items: { item_id: string; restaurant_id: string };
};

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

// Re-read on save. The client cannot choose the farm, item, unit, date picked,
// order quantity or order state. No new pick is created by this endpoint.
async function handle(request: Request, save: boolean) {
  const auth = await requireRole(await createClient(), ["admin", "harvester"], { requireActive: true });
  if (!auth.ok) return auth.response;
  const preview = previewOnly();
  if (save && preview) return fail(403, "preview");
  const query = new URL(request.url).searchParams;
  const lineId = query.get("line");
  const date = query.get("date");
  if (!lineId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(lineId) || !isIsoDate(date)) return fail(400, "invalid");
  const body = save ? await request.json().catch(() => null) : null;
  if (save && (!validAmount(body?.quantity) || typeof body?.plantingId !== "string" ||
    typeof body?.version !== "string" || typeof body?.id !== "string")) return fail(400, "invalid");

  const db = createAdminClient(auth.user?.id);
  const { data, error } = await db.from("order_items")
    .select("quantity_requested,menu_section,picked_at,is_shorted,updated_at,orders!inner(delivery_date,event_date,status,restaurant_id,restaurants!inner(farm_id,slug)),availability_items!inner(item_id,restaurant_id)")
    .eq("id", lineId).maybeSingle();
  if (error) return fail(500, "read");
  const line = data as unknown as Line | null;
  const farmId = line?.orders?.restaurants?.farm_id;
  if (!line?.picked_at || line.is_shorted || !farmId || !line.availability_items?.item_id ||
      line.orders.restaurant_id !== line.availability_items.restaurant_id ||
      line.orders.delivery_date !== date || !["submitted", "in_progress"].includes(line.orders.status)) {
    return fail(409, "changed");
  }

  const { data: pick, error: pickError } = await (db as any).from("planting_harvests")
    .select("id,planting_id,unit,quantity,harvested_on,source,notes,created_at,updated_at" + (preview ? "" : ",field_estimate"))
    .eq("order_item_id", lineId).eq("farm_id", farmId).eq("source", "pick").maybeSingle();
  if (pickError) return fail(500, "read");
  if (!pick) return fail(save ? 409 : 404, save ? "changed" : "unlinked");
  // Migration 117 gives new picks identical timestamps. Any later calendar
  // correction advances updated_at, even if the manager left notes blank.
  if (pick.notes !== MEASURED_PICK && (pick.notes || !pick.created_at || (pick.created_at !== pick.updated_at && pick.field_estimate !== true))) {
    return fail(409, "managed");
  }
  const version = [pick.updated_at, line.picked_at, line.updated_at].join("|");
  if (save && (body.id !== pick.id || body.version !== version)) return fail(409, "changed");

  const { data: candidates, error: plantingError } = await db.from("plantings")
    .select("*").eq("farm_id", farmId).eq("item_id", line.availability_items.item_id)
    .in("status", ["planted", "growing", "harvesting"]).order("id");
  if (plantingError || !candidates) return fail(500, "read");
  const sources = candidates.map(toPlantingRow)
    .filter(p => isInHarvestOn(p, pick.harvested_on) || isInHarvestOn(p, date))
    .map(p => {
      const label = (lang: "en" | "es") => [
        plantingWhere(p, lang), p.crop_name, p.variety, p.sow_date, p.id.slice(0, 6),
      ].filter(Boolean).join(" · ");
      return { id: p.id, label: label("en"), labelEs: label("es") };
    });

  if (!sources.length) return fail(409, "unlinked");
  if (!save) {
    // An accepted event request may share a kitchen's regular order. Label only its own portion.
    let event = line.menu_section === "events" || !!line.orders.event_date || line.orders.restaurants.slug === "events";
    if (!event) {
      const { data: linked, error: linkError } = await db.from("event_requests").select("order_item_id")
        .eq("order_item_id", lineId).eq("status", "accepted").limit(1);
      if (linkError) return fail(500, "read");
      event = !!linked?.length;
    }
    const measurement: Measurement = {
      id: pick.id, version, quantity: Number(pick.quantity), requested: Number(line.quantity_requested),
      unit: pick.unit, pickedOn: pick.harvested_on, event,
      measured: isMeasuredPick(pick), preview, plantingId: pick.planting_id, sources,
    };
    return NextResponse.json(measurement, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (!sources.some(p => p.id === body.plantingId)) return fail(409, "changed");
  const { data: saved, error: writeError } = await db.from("planting_harvests")
    .update({ planting_id: body.plantingId, quantity: body.quantity, notes: MEASURED_PICK })
    .eq("id", pick.id).eq("order_item_id", lineId).eq("source", "pick")
    .eq("farm_id", farmId).eq("updated_at", pick.updated_at)
    .select("updated_at").maybeSingle();
  if (writeError) return fail(500, "write");
  if (!saved) return fail(409, "changed");
  return NextResponse.json({ version: [saved.updated_at, line.picked_at, line.updated_at].join("|") });
}

export const GET = (request: Request) => handle(request, false);
export const PATCH = (request: Request) => handle(request, true);
