import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTaskManager } from "@/lib/tasks/auth";
import { dueKind, nextWindow } from "@/lib/tasks/due";
import { addDays, todayIso } from "@/lib/tasks/dates";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/tasks/[id]/snooze
 *
 * Body: { days?: number, until_date?: string }
 * Either bumps the due_date by N days from today, or sets it to a specific
 * future date. A "week of" or "by end of month" task moves to the next week or
 * month instead, whatever number of days is sent. Status stays 'open' (snooze = move forward, not hide).
 */
export async function POST(request: Request, ctx: RouteCtx) {
  const auth = await requireTaskManager();
  if (!auth.ok) return auth.res;
  const { id } = await ctx.params;

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    // empty body ok
  }

  let newDate: string | null = null;
  if (typeof body.until_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.until_date)) {
    newDate = body.until_date;
  } else if (typeof body.days === "number" && body.days > 0 && body.days <= 365) {
    newDate = addDays(todayIso(), body.days);
  }

  if (!newDate) {
    return NextResponse.json(
      { error: "Provide either { days: number } or { until_date: 'YYYY-MM-DD' }" },
      { status: 400 },
    );
  }

  const admin = createAdminClient(auth.userId);
  let kind = "day";
  if (typeof body.until_date !== "string") {
    const { data: row } = await admin
      .from("farm_tasks")
      .select("due_date, due_kind")
      .eq("farm_id", auth.farmId)
      .eq("id", id)
      .maybeSingle();
    if (row && dueKind(row) !== "day") {
      kind = dueKind(row);
      newDate = nextWindow(row, todayIso());
    }
  }
  const { data, error } = await admin
    .from("farm_tasks")
    .update({ due_date: newDate, due_kind: kind, snoozed_until: newDate })
    .eq("farm_id", auth.farmId)
    .eq("id", id)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Snooze failed" }, { status: 500 });
  }
  return NextResponse.json({ task: data });
}
