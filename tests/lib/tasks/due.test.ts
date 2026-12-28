import { describe, expect, it } from "vitest";
import { canUseWindow, dueEnd, dueStart, groupByDue, nextWindow, parseDue, weekRange, windowLabel } from "@/lib/tasks/due";
import { groupWorkday, needsEarlyConfirmation } from "@/lib/tasks/workday";
import { sanitizeStages } from "@/lib/tasks/stages";

const week = { due_date: "2027-01-06", due_kind: "week" };
const month = { due_date: "2027-01-31", due_kind: "month" };

describe("task due windows", () => {
  it("a week runs Thursday to Wednesday, across the new year", () => {
    for (const d of ["2026-12-31", "2027-01-01", "2027-01-06"]) expect(dueEnd("week", d)).toBe("2027-01-06");
    expect(dueEnd("week", "2026-12-30")).toBe("2026-12-30");
    expect(dueEnd("week", "2027-01-07")).toBe("2027-01-13");
    expect(dueStart(week)).toBe("2026-12-31");
  });
  it("a month ends on its last day", () => {
    expect(dueEnd("month", "2027-02-03")).toBe("2027-02-28");
    expect(dueEnd("month", "2028-02-03")).toBe("2028-02-29");
    expect(dueEnd("month", "2026-12-28")).toBe("2026-12-31");
    expect(dueStart(month)).toBe("2027-01-01");
  });
  it("checks what a form sends", () => {
    expect(parseDue("2027-01-02", "week")).toEqual(week);
    expect(parseDue("2027-01-02", undefined)).toEqual({ due_date: "2027-01-02", due_kind: "day" });
    expect(parseDue("2027-02-30", "day")).toBeNull();
    expect(parseDue("2027-01-02", "year")).toBeNull();
    expect(parseDue(undefined, "week")).toBeNull();
  });
  it("moves to the next week or month, from today when late", () => {
    expect(nextWindow(week, "2027-01-02")).toBe("2027-01-13");
    expect(nextWindow(week, "2027-01-20")).toBe("2027-01-27");
    expect(nextWindow(month, "2026-12-28")).toBe("2027-02-28");
  });
  it("names the window in both languages", () => {
    expect(weekRange("2027-01-06")).toBe("Dec 31 – Jan 6");
    expect(windowLabel(week)).toBe("Week of Dec 31 – Jan 6");
    expect(windowLabel(month)).toBe("By the end of January");
    expect(windowLabel(month, "es")).toBe("Antes de que termine enero");
    expect(windowLabel({ due_date: "2027-01-06" })).toBeNull();
  });
  it("is late only after the window ends, and due on its last day", () => {
    const t = { ...week, priority: 2 };
    expect(groupWorkday([t], "2027-01-03").week).toEqual([t]);
    expect(groupWorkday([t], "2027-01-06").due).toEqual([t]);
    expect(groupWorkday([t], "2027-01-07").overdue).toEqual([t]);
    expect(needsEarlyConfirmation("complete", dueStart(week), "2027-01-01")).toBe(false);
    expect(needsEarlyConfirmation("complete", dueStart(week), "2026-12-30")).toBe(true);
  });
  it("keeps a week apart from its last day in a list", () => {
    const day = { due_date: "2027-01-06" };
    expect(groupByDue([day, week, month]).map((g) => g.due)).toEqual([week, month, day]);
  });
  it("scheduled work keeps exact days", () => {
    expect(canUseWindow({ source: "manual" })).toBe(true);
    expect(canUseWindow({ source: "recurring-item" })).toBe(false);
    expect(canUseWindow({ source: "manual", planting_id: "p" })).toBe(false);
  });
  it("later steps can be for a week or a month", () => {
    expect(sanitizeStages([{ title: "Weed", due_date: "2027-01-02", due_kind: "month" }])[0]).toMatchObject({ due_date: "2027-01-31", due_kind: "month" });
  });
});
