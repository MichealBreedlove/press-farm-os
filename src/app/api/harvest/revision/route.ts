import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/api-auth";
import { isIsoDate } from "@/lib/planting-calendar/compute";
import { previewOnly } from "@/lib/operations/preview";
import { sheetRevision } from "@/lib/field/revision";

export async function GET(request:Request) {
  const auth = await requireRole(await createClient(), ["harvester","admin"], {requireActive:true});
  if (!auth.ok) return auth.response;
  const date = new URL(request.url).searchParams.get("date");
  if (!isIsoDate(date)) return NextResponse.json({ error:"Invalid day" },{status:400});
  const db = createAdminClient() as any;
  const version = previewOnly() ? "" : ",field_version";
  const [orders, deliveries] = await Promise.all([
    db.from("orders").select("id,status,updated_at,order_items(id,updated_at,received_at"+version+")").eq("delivery_date",date),
    db.from("deliveries").select("id,status,closed_at,delivery_items(id,received_at,quantity"+version+")").eq("delivery_date",date),
  ]);
  if (orders.error || deliveries.error || !orders.data || !deliveries.data)
    return NextResponse.json({ error:"Refresh unavailable" },{status:503});
  return NextResponse.json({ revision:sheetRevision(orders.data,deliveries.data) },
    {headers:{"Cache-Control":"private, no-store"}});
}
