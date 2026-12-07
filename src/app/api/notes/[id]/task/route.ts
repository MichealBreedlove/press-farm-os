import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/tasks/auth";
import { taskFromNote } from "@/lib/notes";
import { todayPacific } from "@/lib/utils";

/**
 * POST /api/notes/[id]/task — turn a farm note into a task (admin only).
 *
 * "Weeds coming up at the north end" seen on the field walk becomes a task in
 * the same place, with the note's pictures, due today unless `due_date` says
 * otherwise. It is a hand-made task with nobody picked, so it is for anyone.
 * The note remembers the task (`task_id`), so it is made once: a second call
 * answers 409 with the task it already has.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.res;
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);

  const admin = createAdminClient();
  const { data: note } = await admin
    .from("farm_notes")
    .select("id, text, location_place, location_quadrant, location_rows, photo_urls, task_id")
    .eq("farm_id", auth.farmId)
    .eq("id", id)
    .maybeSingle();
  if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });
  if (note.task_id) return NextResponse.json({ error: "This note is already on the task list.", task_id: note.task_id }, { status: 409 });

  const dueDate = typeof body?.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.due_date) ? body.due_date : todayPacific();
  const { data: task, error } = await admin
    .from("farm_tasks")
    .insert({ farm_id: auth.farmId, ...taskFromNote(note, dueDate) })
    .select("*")
    .single();
  if (error || !task) {
    console.error("[NOTES] note → task failed", error);
    return NextResponse.json({ error: "The task could not be added." }, { status: 500 });
  }
  await admin.from("farm_notes").update({ task_id: task.id }).eq("id", note.id);
  return NextResponse.json({ task, note: { ...note, task_id: task.id } });
}
