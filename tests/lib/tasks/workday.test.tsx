import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BoardTask } from "@/lib/tasks/board";
import { groupWorkday, needsEarlyConfirmation, taskActionOutcome } from "@/lib/tasks/workday";
import { FarmTasks } from "@/app/harvest/FarmTasks";
import { TaskBoardView } from "@/components/shared/TaskBoardView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const today = "2026-12-20";
const base: BoardTask = {
  id: "task", title: "Water the radishes", title_es: "Regar los rábanos",
  description: "Water for 10 minutes", description_es: "Regar por 10 minutos",
  type: "custom", due_date: today, due_time: null, priority: 2,
  photo_urls: [], completed_at: null, completed_by_name: null,
  assignee_ids: ["worker"], assignee_names: ["Alex"],
  location_place: "farm", location_quadrant: 2, location_rows: "4-5",
  stage_index: null, stage_count: null, is_microgreen: false, subject: null,
};
const urgent = { ...base, id: "urgent", title: "Urgent sowing", priority: 1 as const };
const overdue = { ...base, id: "late", title: "Yesterday's work", due_date: "2026-12-19" };
const future = { ...base, id: "future", title: "Tomorrow's work", due_date: "2026-12-21" };
const other = { ...base, id: "other", title: "Other employee only", assignee_ids: ["other"], assignee_names: ["Other"] };
const shared = { ...base, id: "shared", title: "Shared task", assignee_ids: [], assignee_names: [] };

describe("employee workday", () => {
  it("groups urgent and overdue tasks once, preserving existing order inside each group", () => {
    const list = [base, overdue, urgent, shared, { ...urgent, id: "late-urgent", due_date: overdue.due_date }];
    const grouped = groupWorkday(list, today);
    expect(grouped.urgent.map((t) => t.id)).toEqual(["urgent", "late-urgent"]);
    expect(grouped.overdue.map((t) => t.id)).toEqual(["late"]);
    expect(grouped.due.map((t) => t.id)).toEqual(["task", "shared"]);
    expect(list).toHaveLength(5);
  });
  it("only prompts for completing work ahead of schedule", () => {
    expect(needsEarlyConfirmation("complete", future.due_date, today)).toBe(true);
    expect(needsEarlyConfirmation("complete", today, today)).toBe(false);
    expect(needsEarlyConfirmation("complete", overdue.due_date, today)).toBe(false);
    expect(needsEarlyConfirmation("reopen", future.due_date, today)).toBe(false);
  });
  it("does not claim a conflict or blocked planting undo as success", () => {
    expect(taskActionOutcome("complete", 200, "completed")).toBe("saved");
    expect(taskActionOutcome("reopen", 200, "open")).toBe("saved");
    expect(taskActionOutcome("reopen", 200, "completed")).toBe("refresh");
    expect(taskActionOutcome("complete", 409, undefined)).toBe("refresh");
    expect(taskActionOutcome("complete", 200, undefined)).toBe("refresh");
    expect(taskActionOutcome("complete", 403, undefined)).toBe("error");
    expect(taskActionOutcome("complete", 500, undefined)).toBe("error");
  });
  it("shows assignments, location, instructions, upcoming work and personal scope", () => {
    const html = renderToStaticMarkup(<FarmTasks lang="en" today={today} todayTasks={[base, urgent, overdue, shared, other]} upcomingTasks={[future]} doneTasks={[]} meId="worker" />);
    expect(html).toContain("Urgent · do first");
    expect(html).toContain("Other overdue tasks");
    expect(html).toContain("Quadrant 2");
    expect(html).toContain("Assigned to");
    expect(html).toContain("Alex");
    expect(html).toContain("Water for 10 minutes");
    expect(html).toContain("Shared task");
    expect(html).not.toContain("Other employee only");
    expect(html).toContain("Tomorrow");
    expect(html).toContain("Team finished");
  });
  it("localizes the employee board and states when a location is missing", () => {
    const html = renderToStaticMarkup(<FarmTasks lang="es" today={today} todayTasks={[{ ...base, location_place: null, location_quadrant: null, location_rows: null }]} upcomingTasks={[]} doneTasks={[]} meId="worker" />);
    expect(html).toContain("Dónde");
    expect(html).toContain("Lugar no indicado");
    expect(html).toContain("Regar por 10 minutos");
    expect(html).toContain("Asignada a");
  });
  it("preserves read-only receiver and liaison boards", () => {
    const html = renderToStaticMarkup(<TaskBoardView board={{ todo: [base, urgent], upcoming: [future], done: [] }} today={today} bilingual />);
    expect(html).toContain("Urgentes");
    expect(html).toContain("Regar los rábanos");
    expect(html).not.toContain("<button");
    const lead = renderToStaticMarkup(<TaskBoardView board={{ todo: [base], upcoming: [future], done: [] }} today={today} bilingual canComplete />);
    expect(lead).toContain("Finished / Terminada");
    expect(lead).not.toContain("Delete");
    const manager = renderToStaticMarkup(<TaskBoardView board={{ todo: [base], upcoming: [future], done: [] }} today={today} manageBase="/liaison/tasks" />);
    expect(manager).toContain('href="/liaison/tasks/new"');
    expect(manager).toContain('href="/liaison/tasks/task/edit"');
    expect(manager).toContain("Delete");
    expect(manager).toContain("Finished");
  });
});
