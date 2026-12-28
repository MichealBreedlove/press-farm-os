import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { cleanAnswers, DECISIONS_KEY, parseDecisions } from "@/lib/meeting/crop-decisions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** POST /api/meeting/crop-decisions — `{ year, answers }` saves one year's Yes and No answers. */
export async function POST(request: Request) {
  const auth = await requireAdmin(await createClient());
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const answers = cleanAnswers(body?.answers);
  const year = body?.year;
  if (!answers || !Number.isInteger(year) || year < 2024 || year > 2099) {
    return NextResponse.json({ error: "A year and its answers are needed" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [row, farm] = await Promise.all([
    admin.from("farm_settings").select("value").eq("key", DECISIONS_KEY).maybeSingle(),
    admin.from("farms").select("id").limit(1).maybeSingle(),
  ]);
  let saved;
  try {
    if (row.error) throw row.error;
    if (farm.error || !farm.data) throw farm.error ?? new Error("no farm");
    saved = parseDecisions(row.data?.value);
  } catch (err) {
    console.error("[crop-decisions] unreadable:", err);
    return NextResponse.json({ error: "The saved decisions could not be read" }, { status: 500 });
  }

  const value = JSON.stringify({ ...saved, [year]: answers });
  const { error } = await admin.from("farm_settings").upsert({ farm_id: farm.data!.id, key: DECISIONS_KEY, value }, { onConflict: "farm_id,key" });
  if (error) {
    console.error("[crop-decisions] save failed:", error);
    return NextResponse.json({ error: "That could not be saved" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
