import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayPacific } from "@/lib/utils";
import { previewOnly } from "@/lib/operations/preview";
import { reviewKey } from "@/lib/operations/crew";
import { loadCrew } from "@/lib/operations/crew-server";
import type { Json } from "@/types/database";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;
  if (previewOnly()) return fail("Practice mode cannot change crew tasks.", 403);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail("Send JSON.", 415);
  const body = await request.json().catch(() => null);
  if (typeof body?.review !== "string" || !body.review || body.review.length > 5000 ||
      typeof body.personId !== "string" || !body.personId) return fail("Review the task and choose a crew member.");

  const db = createAdminClient(auth.user?.id);
  const conflict = () => fail("This work has changed or is already assigned. Refresh and check Tasks.", 409);
  try {
    const farm = await db.from("farms").select("id").single();
    if (farm.error || !farm.data?.id) return fail("Unable to verify the farm.", 503);
    const crew = await loadCrew(db, farm.data.id, todayPacific());
    if (!crew.people.some(p => p.role === "admin" && p.id === auth.user.id)) return fail("Active manager required.", 403);
    const task = crew.suggestions.find(s => reviewKey(s) === body.review);
    if (!task) return conflict();
    const person = crew.people.find(p => p.id === body.personId);
    if (!person) return fail("Choose an active crew member.", 409);

    // generator_key is unique. Retried or simultaneous requests never
    // overwrite existing assignments, completion records or hand edits.
    const { data, error } = await db.from("farm_tasks").insert({
      ...task, farm_id:farm.data.id, status:"open", priority:task.type === "maintenance" ? 3 : 2, assigned_to:person.id,
      assignee_ids:[person.id], source_ref:{ ...task.source_ref, approved_by:auth.user.id } as Json,
    }).select("id").single();
    if (error?.code === "23505") return conflict();
    if (error || !data?.id) return fail("Could not add this task. Check Tasks before retrying.", 503);
    return NextResponse.json({ id:data.id }, { status:201 });
  } catch {
    return fail("Could not verify crew records. Check Tasks before retrying.", 503);
  }
}
