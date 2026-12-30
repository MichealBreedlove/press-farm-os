import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { previewOnly } from "@/lib/operations/preview";
import { readSoil } from "@/lib/operations/field-journal";
import { GroundConflict,saveSoil } from "@/lib/operations/field-journal-server";
import { todayPacific } from "@/lib/utils";

const problem=(error:string,status:number)=>NextResponse.json({error},{status});
export async function POST(request:Request) {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return problem("Practice entries stay in this preview.",403);
  const origin=request.headers.get("origin");
  if (origin && origin!==new URL(request.url).origin) return problem("Reload before saving.",403);
  if (request.headers.get("content-type")?.split(";")[0].trim()!=="application/json") return problem("Use JSON.",415);
  const today=todayPacific();
  const input=readSoil(await request.json().catch(()=>null),today);
  if (!input) return problem("Check the observation date, row and readings.",422);
  try {
    const db=createAdminClient(auth.user.id);
    const farm=await db.from("farms").select("id").single();
    if (farm.error || !farm.data?.id) return problem("Cannot verify the farm.",403);
    const entry=await saveSoil(db,farm.data.id,input,today);
    return NextResponse.json({entry});
  } catch (e) {
    if (e instanceof GroundConflict) return problem(e.message,409);
    return problem("Could not confirm the observation. Check the history or retry the same entry.",503);
  }
}
