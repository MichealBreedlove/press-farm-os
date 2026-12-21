import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { dashboardWork, dashboardDeliveryDays, dashboardMoney, type DashboardTask } from "@/lib/dashboard-operations";
import { DashboardOperations } from "@/components/admin/DashboardOperations";
import type { TaskPerson } from "@/lib/tasks/people";

const today = "2026-12-20";
const people: TaskPerson[] = [
  { id: "owner", name: "Micheal Breedlove", role: "admin" },
  { id: "one", name: "Farm Hand One", role: "harvester" },
  { id: "two", name: "Farm Hand Two", role: "head_farmhand" },
  { id: "idle", name: "New Employee", role: "harvester" },
];
function task(id: string, patch: Partial<DashboardTask> = {}): DashboardTask {
  return { id, title: id, status: "open", due_date: today, due_time: null, priority: 2,
    source: "manual", assigned_to: null, assignee_ids: null, stage_group_id: null, stage_index: null,
    location_place: null, location_quadrant: null, location_rows: null, ...patch };
}
describe("management dashboard", () => {
  it("counts actionable tasks once even when shared, with overdue and urgent as subsets", () => {
    const work = dashboardWork([
      task("shared", { assignee_ids: ["one", "two", "one"], priority: 1, due_date: "2026-12-19" }),
      task("automated", { source: "recurring-item" }),
      task("anyone"),
      task("future", { assigned_to: "one", due_date: "2026-12-27" }),
      task("beyond", { due_date: "2026-12-28" }),
      task("done", { status: "completed" }),
    ], people, today);
    expect(work.due.map(t => t.id)).toEqual(["shared", "anyone", "automated"]);
    expect(work.overdue).toBe(1);
    expect(work.urgent).toBe(1);
    expect(work.upcoming.map(t => t.id)).toEqual(["future"]);
    expect(work.workload).toEqual([
      { id: "owner", name: "Micheal Breedlove", todo: 1, upcoming: 0 },
      { id: "one", name: "Farm Hand One", todo: 1, upcoming: 1 },
      { id: "two", name: "Farm Hand Two", todo: 1, upcoming: 0 },
      { id: "idle", name: "New Employee", todo: 0, upcoming: 0 },
      { id: null, name: "Anyone / unassigned", todo: 1, upcoming: 0 },
    ]);
  });
  it("blocks follow-on steps behind snoozed or out-of-window earlier steps", () => {
    const work = dashboardWork([
      task("snoozed", { status: "snoozed", stage_group_id: "s", stage_index: 1 }),
      task("blocked", { stage_group_id: "s", stage_index: 2 }),
      task("later", { stage_group_id: "f", stage_index: 1, due_date: "2026-12-31" }),
      task("also blocked", { stage_group_id: "f", stage_index: 2 }),
      task("current", { stage_group_id: "c", stage_index: 2 }),
    ], people, today);
    expect(work.due.map(t => t.id)).toEqual(["current"]);
    expect(work.upcoming).toEqual([]);
  });
  it("groups every kitchen and duplicate event submission into one delivery date, retaining both statuses", () => {
    const order = (restaurant_id: string, name: string, status: string, delivery_date = today) =>
      ({ restaurant_id, status, delivery_date, restaurant: { name } });
    const days = dashboardDeliveryDays([
      order("p", "PRESS", "submitted"), order("p", "PRESS", "in_progress"),
      order("u", "Understudy", "submitted"), order("e", "Events", "submitted"),
      order("e", "Events", "submitted"), order("b", "PRESS Bar", "in_progress"),
      order("p", "PRESS", "fulfilled"), order("e", "Events", "draft", "2026-12-21"),
      order("p", "PRESS", "submitted", "2026-12-24"),
    ]);
    expect(days).toEqual([
      { date: today, kitchenCount: 4, pending: ["Events", "PRESS", "Understudy"], receiving: ["PRESS", "PRESS Bar"] },
      { date: "2026-12-24", kitchenCount: 1, pending: ["PRESS"], receiving: [] },
    ]);
  });
  it("sums numeric database amounts rather than concatenating decimal strings", () => {
    expect(dashboardMoney([{ amount: "12.50" }, { amount: 7.25 }, { amount: null }])).toBe(19.75);
  });
  it("labels failed reads visibly rather than treating them as empty; labels planned estimates", () => {
    const missing = renderToStaticMarkup(<DashboardOperations today={today} work={null} days={null} harvests={null} />);
    expect(missing).toContain("Task data could not load");
    expect(missing).toContain("Order data could not load");
    expect(missing).toContain("Harvest estimates could not load");
    const ready = renderToStaticMarkup(<DashboardOperations today={today}
      work={dashboardWork([], people, today)} days={[]}
      harvests={[{ id: "crop", label: "Sungold", where: "Row 4", date: today, planned: true }]} />);
    expect(ready).toContain("No actionable tasks due today");
    expect(ready).toContain("New Employee");
    expect(ready).toContain("Planned — not planted yet");
    expect(ready).toContain("not confirmed quantities");
    expect(ready).toContain('href="/admin/tasks"');
  });
});
