import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { isMeasuredHarvest, validAmount } from "@/lib/yield-capture/measurement";
import { todayPacific } from "@/lib/utils";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fail = (status:number, error:string) => NextResponse.json({error},{status});
const stale = () => fail(409,"This pick changed. Refresh to check the current record.");

// A manager can supply a missing measurement on an existing pick, including
// a closed order. The calendar remains the place for other corrections.
export async function PATCH(request:Request) {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return fail(403,"Preview only.");
  if (request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")
    return fail(415,"Use a JSON measurement.");
  const body=await request.json().catch(()=>null);
  if (typeof body?.id!=="string" || !uuid.test(body.id) ||
      typeof body.plantingId!=="string" || !uuid.test(body.plantingId) ||
      typeof body.version!=="string" || !body.version || !validAmount(body.quantity) ||
      Object.keys(body).some(k=>!["id","plantingId","version","quantity"].includes(k)))
    return fail(400,"Check the measurement and pick.");

  const db=createAdminClient(auth.user.id);
  const {data:farm,error:unavailable}=await db.from("farms").select("id").single();
  if (unavailable || !farm?.id) return fail(503,"Farm unavailable.");
  const {data:prior,error}=await (db as any).from("planting_harvests")
    .select("id,order_item_id,updated_at,harvested_on,field_estimate,source,notes")
    .eq("farm_id",farm.id).eq("id",body.id).eq("planting_id",body.plantingId).eq("source","pick").maybeSingle();
  if (error) return fail(503,"Pick unavailable.");
  if (!prior?.order_item_id || prior.updated_at!==body.version || prior.harvested_on>todayPacific() ||
      isMeasuredHarvest(prior)) return stale();

  // Migration 126 clears field_estimate on a direct update, even when the
  // measured amount happens to match the order. Preserve notes and identity.
  const {data:saved,error:writeError}=await db.from("planting_harvests")
    .update({quantity:body.quantity})
    .eq("farm_id",farm.id).eq("id",body.id).eq("planting_id",body.plantingId)
    .eq("source","pick").eq("order_item_id",prior.order_item_id)
    .eq("updated_at",prior.updated_at).select("id").maybeSingle();
  if (writeError) return fail(503,"Refresh to check the pick before trying again.");
  if (!saved) return stale();
  return NextResponse.json({ok:true});
}
