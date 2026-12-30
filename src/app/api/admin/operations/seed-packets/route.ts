import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { previewOnly } from "@/lib/operations/preview";
import { savePacketTerms } from "@/lib/operations/seed-purchases-server";
import { SEEDS_ENABLED } from "@/lib/constants";

export async function POST(request:Request) {
  const auth=await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly() || !SEEDS_ENABLED) return NextResponse.json({error:"Packet edits unavailable."},{status:403});
  const origin=request.headers.get("origin");
  if(origin && origin!==new URL(request.url).origin) return NextResponse.json({error:"Reload before saving."},{status:403});
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")
    return NextResponse.json({error:"Use JSON."},{status:415});
  try{
    const result=await savePacketTerms(createAdminClient(auth.user.id),await request.json().catch(()=>null));
    return NextResponse.json(result.body,{status:result.status});
  }catch{
    return NextResponse.json({error:"Check saved packet details before retrying."},{status:503});
  }
}
