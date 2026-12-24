import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { previewOnly } from "@/lib/operations/preview";
import { isStockChange } from "@/lib/produce";

const fail = (error:string,status:number) => NextResponse.json({error},{status});

export async function POST(req: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return fail("Practice changes stay on this page.",403);
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return fail("Reload this page to continue.",403);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return fail("Send a stock change as JSON.",415);

  const change: unknown = await req.json().catch(() => null);
  if (!isStockChange(change)) return fail("Check the crop, unit, amount and reason.",400);

  const db = createAdminClient(auth.user.id);
  const farm = await db.from("farms").select("id").single();
  if (farm.error || !farm.data?.id) return fail("Could not verify the farm.",503);
  const {data,error} = await (db as any).rpc("record_produce_movement",{
    p_farm: farm.data.id, p_actor: auth.user.id, p_token: change.id,
    p_item: change.item_id, p_unit: change.unit, p_action: change.action,
    p_quantity: change.quantity, p_note: change.note, p_expected: change.revision,
  });
  if (error?.message === "PRODUCE_FORBIDDEN") return fail("Manager access required.",403);
  if (error?.message === "PRODUCE_CHANGED" || error?.code === "23505")
    return fail("Stock or catalog changed. Refresh and check the latest record before continuing.",409);
  if (error?.message === "PRODUCE_RANGE" || error?.message === "PRODUCE_INVALID")
    return fail("Check the amount and reason. Stock cannot go below zero or above 1,000,000.",400);
  if (error || typeof data?.replayed !== "boolean") return fail("Could not confirm the save.",503);
  return NextResponse.json({ok:true,replayed:data.replayed});
}
