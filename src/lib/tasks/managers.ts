/**
 * Who runs the farm task list: sees every task and may create, edit, delete
 * and finish any of them. Farm hands and the Head Farm Hand are not here —
 * they may only finish / undo (see `requireTaskWorker`).
 */
export const TASK_MANAGER_ROLES = ["admin", "receiver", "liaison"] as const;
export type TaskManagerRole = (typeof TASK_MANAGER_ROLES)[number];

export function isTaskManager(role: string | null | undefined): boolean {
  return (TASK_MANAGER_ROLES as readonly string[]).includes(role ?? "");
}
