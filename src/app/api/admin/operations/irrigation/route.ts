import {NextResponse} from "next/server";
import {requireAdmin} from "@/lib/api-auth";
import {createAdminClient} from "@/lib/supabase/admin";
import {createClient} from "@/lib/supabase/server";
import {previewOnly} from "@/lib/operations/preview";
import {savePlanningSetting} from "@/lib/operations/planning-setting-server";
import {zoneKey,zones} from "@/lib/operations/irrigation";

const fail=(error:string,status:number)=>NextResponse.json({error},{status});
export async function POST(request:Request) {
  const auth=await requireAdmin(await createClient());
  if(!auth.ok)return auth.response;
  const origin=request.headers.get("origin");
  if(previewOnly() || (origin && origin!==new URL(request.url).origin))return fail("Saving unavailable here.",403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return fail("Use JSON.",415);
  const body=await request.json().catch(()=>null);
  const next=zones(body?.next);
  const before=body?.before===null ? null : zones(body?.before);
  if(!next?.length || (before===null && body?.before!==null) || next.length<(before?.length??0))
    return fail("Check zone names, measurements and saved settings.",400);
  try{
    const db=createAdminClient(auth.user.id);
    const farm=await db.from("farms").select("id").single();
    if(farm.error || !farm.data?.id)throw new Error();
    const ok=await savePlanningSetting(db,farm.data.id,zoneKey,before,next);
    if(!ok)return fail("Zone settings changed. Refresh and check them before saving.",409);
    return NextResponse.json({zones:next});
  }catch{return fail("Cannot verify the save. Reload and check settings before retrying.",503);}
}
