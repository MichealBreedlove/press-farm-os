import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole } from "@/lib/api-auth";
import { recordPicks } from "@/lib/planting-calendar/server";
import { previewOnly } from "@/lib/operations/preview";
import { pickDate } from "@/lib/field/pick-date";
import { validChange } from "@/lib/field/change";

function fail(status: number, error: string) { return NextResponse.json({ error },{status}); }

export async function POST(request: Request) {
  const auth = await requireRole(await createClient(), ["admin","harvester"], {requireActive:true});
  if (!auth.ok) return auth.response;
  if (previewOnly()) return fail(403,"Preview changes stay on this device.");
  const body: unknown = await request.json().catch(() => null);
  if (!validChange(body)) return fail(400,"Refresh the sheet to get the current quantities.");
  if (body.actor !== auth.user.id || (body.stage !== "pick" && auth.role !== "admin"))
    return fail(403,"Check the signed-in account.");
  const occurredOn = pickDate("time" in body ? body.time : undefined);
  if (!occurredOn) return fail(400,"Check the device clock and review the pick date.");
  const admin = createAdminClient(auth.user.id);
  const lines = body.lines.map(({id,version,qty,bonus}) => ({id,version,qty,bonus}));
  const { data, error } = await (admin as any).rpc("apply_field_change", {
    p_actor:auth.user.id,p_date:body.date,p_token:body.token,p_stage:body.stage,p_checked:body.checked,p_lines:lines,
  });
  if (error) {
    if (error.message?.includes("FIELD_CHANGED")) return fail(409,"The delivery changed. Review the latest quantities.");
    if (error.message?.includes("FIELD_FORBIDDEN")) return fail(403,"Access denied.");
    if (error.message?.includes("FIELD_INVALID")) return fail(400,"Check the selected lines.");
    console.error("[field] save unavailable",error.code);
    return fail(503,"Could not confirm the save.");
  }
  if (data?.updated !== lines.length) return fail(503,"Could not confirm the save.");
  if (body.stage === "pick" && body.checked && !data.replayed) {
    await recordPicks(admin, lines.map(l => l.id), body.checked, auth.user.id, occurredOn);
  }
  return NextResponse.json({ token:body.token, updated:data.updated, picked:body.checked, replayed:data.replayed });
}
