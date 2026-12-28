/**
 * Shared admin-gate helper for task API routes. Returns the user_id +
 * farm_id when authorized, or a NextResponse if not.
 *
 * Press Farm OS is single-tenant, so we always resolve to the single farm row.
 */

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin as requireAdminSession, requireRole } from "@/lib/api-auth";
import { TASK_MANAGER_ROLES, type TaskManagerRole } from "./managers";

export type AuthOk = { ok: true; userId: string; farmId: string };
export type AuthErr = { ok: false; res: NextResponse };

/**
 * Thin wrapper over the shared `requireAdmin` in src/lib/api-auth.ts (so a
 * change to the admin gate — e.g. the is_active check — reaches the task
 * routes too) that additionally resolves the single farm row.
 */
export async function requireAdmin(): Promise<AuthOk | AuthErr> {
  const supabase = await createClient();
  const auth = await requireAdminSession(supabase);
  if (!auth.ok) return { ok: false, res: auth.response };
  const user = auth.user;

  const admin = createAdminClient();
  const { data: farms } = await (admin as any).from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) {
    return {
      ok: false,
      res: NextResponse.json({ error: "Farm not seeded" }, { status: 500 }),
    };
  }
  return { ok: true, userId: user.id, farmId };
}

/**
 * Gate for running the task list — create, edit, move, delete. The farm owner,
 * the Receiver and the Farm Liaison (Micheal 2026-12-28: "the same access to
 * the task lists"). Task routes only: regenerating the automatic tasks, chef
 * email drafts and every other admin route stay on `requireAdmin`.
 */
export async function requireTaskManager(): Promise<AuthOk | AuthErr> {
  const supabase = await createClient();
  const auth = await requireRole(supabase, [...TASK_MANAGER_ROLES]);
  if (!auth.ok) return { ok: false, res: auth.response };

  const admin = createAdminClient();
  const { data: farms } = await admin.from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) {
    return { ok: false, res: NextResponse.json({ error: "Farm not seeded" }, { status: 500 }) };
  }
  return { ok: true, userId: auth.user.id, farmId };
}

export type WorkerOk = AuthOk & { role: TaskManagerRole | "harvester" | "head_farmhand" };

/**
 * Gate for the two task actions the Farm Hand account may take — marking a
 * task finished and undoing that. The task managers (`TASK_MANAGER_ROLES`) +
 * active harvester ("Farm Hand") + active Head Farm Hand; everything else
 * about tasks (create, edit, snooze, cancel) is `requireTaskManager`.
 */
export async function requireTaskWorker(): Promise<WorkerOk | AuthErr> {
  const supabase = await createClient();
  const auth = await requireRole(supabase, [...TASK_MANAGER_ROLES, "harvester", "head_farmhand"]);
  if (!auth.ok) return { ok: false, res: auth.response };

  const admin = createAdminClient();
  const { data: farms } = await (admin as any).from("farms").select("id").limit(1);
  const farmId = farms?.[0]?.id;
  if (!farmId) {
    return {
      ok: false,
      res: NextResponse.json({ error: "Farm not seeded" }, { status: 500 }),
    };
  }
  return {
    ok: true,
    userId: auth.user.id,
    farmId,
    role: auth.role as WorkerOk["role"],
  };
}
