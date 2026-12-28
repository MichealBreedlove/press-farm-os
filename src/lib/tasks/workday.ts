import { dueKind } from "./due";

/**
 * Presentation only. Never changes assignment, due dates or task status.
 * A task appears in exactly one work queue; the existing priority order is
 * preserved inside each queue.
 */
export type WorkdayTask = { due_date: string; due_kind?: string | null; priority: number };
export function groupWorkday<T extends WorkdayTask>(tasks: readonly T[], today: string) {
  const urgent: T[] = [], overdue: T[] = [], due: T[] = [], week: T[] = [], month: T[] = [];
  for (const task of tasks) {
    if (task.priority === 1) urgent.push(task);
    else if (task.due_date < today) overdue.push(task);
    // On its last day a week / month task is simply due today.
    else if (task.due_date > today && dueKind(task) === "week") week.push(task);
    else if (task.due_date > today && dueKind(task) === "month") month.push(task);
    else due.push(task);
  }
  return { urgent, overdue, due, week, month };
}

/** Future work remains actionable, but only after explicitly confirming it. */
export function needsEarlyConfirmation(action: "complete" | "reopen", startsOn: string, today: string) {
  return action === "complete" && startsOn > today;
}

/** A conflict, or a planting undo refused by the server, must never look saved. */
export function taskActionOutcome(
  action: "complete" | "reopen",
  status: number,
  taskStatus: unknown,
): "saved" | "refresh" | "error" {
  if (status === 409) return "refresh";
  if (status < 200 || status >= 300) return "error";
  return taskStatus === (action === "complete" ? "completed" : "open") ? "saved" : "refresh";
}
