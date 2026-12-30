import { addDaysISO } from "@/lib/utils";
import { effectiveAssigneeIds, summarizeWorkload } from "@/lib/tasks/assign";
import { dueStart } from "@/lib/tasks/due";
import { currentStagesOnly } from "@/lib/tasks/stages";
import type { TaskPerson } from "@/lib/tasks/people";
import type { TaskLocation } from "@/lib/tasks/location";

export interface DashboardTask extends TaskLocation {
  type?: string;
  id: string;
  title: string;
  status: string;
  due_date: string;
  due_kind?: string | null;
  due_time: string | null;
  priority: number;
  source: string;
  assigned_to: string | null;
  assignee_ids: string[] | null;
  stage_group_id: string | null;
  stage_index: number | null;
}

/** Current actionable work only. A snoozed earlier step still blocks later steps. */
export function dashboardWork(tasks: readonly DashboardTask[], people: TaskPerson[], today: string) {
  const lowest = new Map<string, number>();
  for (const task of tasks) {
    if (!["open", "snoozed"].includes(task.status) || !task.stage_group_id || task.stage_index == null) continue;
    lowest.set(task.stage_group_id, Math.min(lowest.get(task.stage_group_id) ?? Infinity, task.stage_index));
  }
  const horizon = addDaysISO(today, 7);
  const peopleById = new Map(people.map((p) => [p.id, p.name]));
  const owner = people.find((p) => p.role === "admin")?.id ?? null;
  const actionable = currentStagesOnly(tasks.filter((t) => t.status === "open" && dueStart(t) <= horizon), lowest)
    .map((t) => {
      const ids = effectiveAssigneeIds(t, owner).filter((id) => peopleById.has(id));
      return { ...t, assignee_ids: ids, assignee_names: ids.map((id) => peopleById.get(id)!) };
    });
  const due = actionable.filter((t) => dueStart(t) <= today).sort((a, b) =>
    a.priority - b.priority || a.due_date.localeCompare(b.due_date) ||
    (a.due_time ?? "99:99").localeCompare(b.due_time ?? "99:99") || a.id.localeCompare(b.id));
  const upcoming = actionable.filter((t) => dueStart(t) > today);
  const workload = summarizeWorkload(due, upcoming);
  // Show active crew even when nobody has assigned any work to them yet.
  const rows = people.map((p) => workload.find((w) => w.id === p.id) ?? { id: p.id, name: p.name, todo: 0, upcoming: 0 });
  const shared = workload.find((w) => w.id === null);
  if (shared) rows.push({ ...shared, name: "Anyone / unassigned" });
  return { due, upcoming, overdue: due.filter((t) => t.due_date < today).length,
    urgent: due.filter((t) => t.priority === 1).length, workload: rows };
}

export interface DashboardOrder {
  delivery_date: string;
  restaurant_id: string;
  status: string;
  restaurant?: { name: string } | null;
}

/** One row per delivery day; count kitchens independently of order submissions. */
export function dashboardDeliveryDays(orders: readonly DashboardOrder[]) {
  const days = new Map<string, { pending: Map<string, string>; receiving: Map<string, string> }>();
  for (const order of orders) {
    if (!["submitted", "in_progress"].includes(order.status) || !order.delivery_date || !order.restaurant_id) continue;
    const group = days.get(order.delivery_date) ?? { pending: new Map(), receiving: new Map() };
    const lane = order.status === "submitted" ? group.pending : group.receiving;
    lane.set(order.restaurant_id, order.restaurant?.name ?? "Kitchen");
    days.set(order.delivery_date, group);
  }
  return Array.from(days, ([date, group]) => ({
    date,
    kitchenCount: new Set([...group.pending.keys(), ...group.receiving.keys()]).size,
    pending: [...group.pending.values()].sort(),
    receiving: [...group.receiving.values()].sort(),
  })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Numeric columns can arrive as numbers or decimal strings; a missing read is not zero. */
export function dashboardMoney(rows: readonly { amount: number | string | null }[]) {
  return rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}
