import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { previewOnly } from "@/lib/operations/preview";
import { serializeMeasurements } from "@/lib/operations/field-guide";
import { loadFieldGuide } from "@/lib/operations/field-guide-server";

const problem = (error:string,status:number) => NextResponse.json({error},{status});
const stale = () => problem("Measurements changed elsewhere. Refresh and review the current layout.",409);
const unavailable = () => problem("Could not confirm the layout. Check the calendar before retrying.",503);

export async function POST(request:Request) {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return problem("Preview measurements stay on this device.",403);
  const body=await request.json().catch(()=>null);
  if (!body || !("expected" in Object(body)) || !body.layout) return problem("Measurements required.",400);
  const db=createAdminClient(auth.user.id);
  try {
    const {farmId,initial}=await loadFieldGuide(db);
    const prior=initial.setting;
    if (prior ? body.expected?.value !== prior.value : body.expected !== null) return stale();
    const value=serializeMeasurements(initial,body.layout);
    if (!value) return problem("Check your measurements and existing bookings before saving.",422);
    // A first save is an insert, never an upsert over another manager's work.
    // An existing setting must still match the exact string read by the client.
    const settings=db.from("farm_settings");
    const update=prior ? settings.update({value}).eq("farm_id",farmId).eq("key","field_layout") : null;
    const write=update && prior ? (prior.value === null ? update.is("value",null) : update.eq("value",prior.value)) :
      settings.insert({farm_id:farmId,key:"field_layout",value});
    const {data,error}=await write.select("value").maybeSingle();
    if (error) return error.code==="23505" ? stale() : unavailable();
    if (data?.value!==value) return stale();
    return NextResponse.json({value});
  } catch { return unavailable(); }
}
