import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTaskWorker } from "@/lib/tasks/auth";
import { isTaskManager } from "@/lib/tasks/managers";
import { isMicrogreenTask } from "@/lib/tasks/assign";
import { afterTaskReopened } from "@/lib/planting-calendar/server";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/tasks/[id]/reopen
 *
 * Reverses a completion. Clears completed_at + completion_notes and
 * flips status back to 'open'. Works on completed, superseded, snoozed,
 * or cancelled tasks.
 *
 * Important: does NOT walk back the recurring_sow_anchor_date if the
 * task was a recurring-item source. The slide-forward trigger only
 * fires on transition INTO completed — reopening leaves the anchor
 * where it landed. If you reopened because the task was completed by
 * accident, manually edit the item's anchor in /admin/items/[id].
 *
 * Task managers + Farm Hand. A farm hand can only undo a COMPLETED task (their
 * "oops, wrong one" button) — cancelled / superseded tasks are for task managers.
 *
 * Planting Calendar: undoing a planting's step puts the planting back as it
 * was, while that step is still the latest one on record. Once a later step
 * is recorded the earlier one stays done and the task is finished again —
 * the response carries the task as it ended up (`afterTaskReopened`).
 */
export async function POST(_req: Request, ctx: RouteCtx) {
  const auth = await requireTaskWorker();
  if (!auth.ok) return auth.res;
  const { id } = await ctx.params;

  const admin = createAdminClient(auth.userId);
  // Microgreen tasks are the farm owner's alone — farm hands can't touch them.
  if (!isTaskManager(auth.role)) {
    const { data: existing } = await admin
      .from("farm_tasks")
      .select("source, microgreen_crop_id, microgreen_batch_id")
      .eq("farm_id", auth.farmId)
      .eq("id", id)
      .maybeSingle();
    if (existing && isMicrogreenTask(existing)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }
  let query = admin
    .from("farm_tasks")
    .update({
      status: "open",
      completed_at: null,
      completed_by: null,
      completion_notes: null,
      superseded_at: null,
      superseded_reason: null,
      snoozed_until: null,
    })
    .eq("farm_id", auth.farmId)
    .eq("id", id);
  if (!isTaskManager(auth.role)) query = query.eq("status", "completed");
  const { data, error } = await query.select("*").maybeSingle();

  if (error) {
    console.error("[TASKS] reopen failed", error);
    return NextResponse.json({ error: "Reopen failed" }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Task not found or not completed" }, { status: 409 });
  }
  if (!data.planting_id) return NextResponse.json({ task: data });
  await afterTaskReopened(admin, auth.farmId, data);
  const { data: after } = await admin.from("farm_tasks").select("*").eq("id", id).maybeSingle();
  return NextResponse.json({ task: after ?? data });
}
