import { isForPerson } from "@/lib/tasks/assign";
import { dueStart } from "@/lib/tasks/due";
import { addDays } from "@/lib/forecasting/dates";

type Assigned = { due_date: string; due_kind?: string | null; priority: number; assignee_ids: string[] };

// Accept only open, visible stages already filtered by the existing crew board.
// Never use the manager feed to compute a count for an employee.
export function workAlerts<T extends Assigned>(rows: T[], me: string, today: string) {
  const tomorrow = addDays(today,1);
  const mine = rows.filter(t => isForPerson(t.assignee_ids,me));
  const due = mine.filter(t => dueStart(t) <= today);
  const byPriority = (a: T, b: T) => a.priority - b.priority || a.due_date.localeCompare(b.due_date);
  const first = due.sort(byPriority)[0] ?? mine.filter(t => dueStart(t) === tomorrow).sort(byPriority)[0];
  return {
    first,
    late: due.filter(t => t.due_date < today).length,
    urgent: due.filter(t => t.priority === 1).length,
    assigned: due.filter(t => t.assignee_ids.length > 0).length,
    shared: due.filter(t => t.assignee_ids.length === 0).length,
    tomorrow: mine.filter(t => dueStart(t) === tomorrow).length,
  };
}
