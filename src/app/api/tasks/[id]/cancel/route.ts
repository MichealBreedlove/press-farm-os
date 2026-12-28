import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTaskManager } from "@/lib/tasks/auth";
import { detachAndRenumber } from "@/lib/tasks/stage-server";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

export async function POST(_req: Request, ctx: RouteCtx) {
  const auth = await requireTaskManager();
  if (!auth.ok) return auth.res;
  const { id } = await ctx.params;

  const admin = createAdminClient(auth.userId);
  const { error } = await admin
    .from("farm_tasks")
    .update({ status: "cancelled" })
    .eq("farm_id", auth.farmId)
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: "Cancel failed" }, { status: 500 });
  }
  await detachAndRenumber(admin, id);
  return NextResponse.json({ ok: true });
}
