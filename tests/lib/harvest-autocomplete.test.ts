import { describe, it, expect } from "vitest";
import { harvestDays, harvestReminders, startOfDayPacific, type AutoOrder } from "@/lib/harvest-autocomplete";
import { todayLines } from "@/lib/today";

const line = (id: string, picked: string | null, over = {}) =>
  ({ id, picked_at: picked, received_at: null, is_shorted: false, updated_at: picked ?? "2026-12-27T20:00:00Z", ...over });
const order = (id: string, lines: ReturnType<typeof line>[], over: Partial<AutoOrder> = {}): AutoOrder =>
  ({ id, delivery_date: "2026-12-28", status: "submitted", order_items: lines, ...over });
const PICK = "2026-12-28T22:00:00Z"; // Mon 2:00 PM Pacific
const after = (hours: number) => new Date(Date.parse(PICK) + hours * 3_600_000);

describe("harvestDays", () => {
  it("completes a fully checked list 12 hours after the last check, started picking or not", () => {
    for (const status of ["submitted", "in_progress"]) {
      const orders = [order("a", [line("1", "2026-12-28T18:00:00Z"), line("2", PICK)], { status })];
      expect(harvestDays(orders, after(11.9))[0].state).toBe("waiting");
      expect(harvestDays(orders, after(12))[0].state).toBe("complete");
    }
  });
  it("reminds from 12 hours and marks the rest at 48 when some items are unchecked", () => {
    const orders = [order("a", [line("1", PICK), line("2", null)])];
    expect(harvestDays(orders, after(11))[0].state).toBe("waiting");
    expect(harvestDays(orders, after(12))[0].state).toBe("check");
    expect(harvestDays(orders, after(47.9))[0].state).toBe("check");
    expect(harvestDays(orders, after(48))[0].state).toBe("harvest-rest");
  });
  it("reads all kitchens of a day as one list", () => {
    const [day] = harvestDays([order("a", [line("1", PICK)]), order("b", [line("2", null)])], after(13));
    expect(day).toMatchObject({ state: "check", unchecked: 1, orderIds: ["a", "b"] });
  });
  it("never completes a list nobody started", () => {
    const orders = [order("a", [line("1", null), line("2", null)])];
    expect(harvestDays(orders, new Date("2026-12-29T07:00:00Z"))[0].state).toBe("waiting"); // still delivery day
    expect(harvestDays(orders, after(100))[0]).toMatchObject({ state: "unstarted", dueAt: null, stuck: false });
  });
  it("counts short and received items as accounted for", () => {
    const orders = [order("a", [line("1", PICK), line("2", null, { is_shorted: true }), line("3", null, { received_at: PICK })])];
    expect(harvestDays(orders, after(12))[0].state).toBe("complete");
  });
  it("starts the clock again after a late addition", () => {
    const orders = [order("a", [line("1", PICK), line("2", null, { updated_at: after(47).toISOString() })])];
    expect(harvestDays(orders, after(49))[0].state).toBe("waiting");
  });
  it("does not start before the delivery day when picked early", () => {
    const orders = [order("a", [line("1", "2026-12-26T20:00:00Z", {})])];
    expect(harvestDays(orders, new Date("2026-12-28T19:00:00Z"))[0].state).toBe("waiting"); // 11 AM Monday
    expect(harvestDays(orders, new Date("2026-12-28T20:00:00Z"))[0].state).toBe("complete"); // noon Monday
  });
  it("leaves future, old, closed and empty orders alone", () => {
    const l = [line("1", PICK)];
    expect(harvestDays([
      order("a", l, { delivery_date: "2026-12-31" }), order("b", l, { delivery_date: "2026-12-20" }),
      order("c", l, { status: "fulfilled" }), order("d", l, { status: "cancelled" }), order("e", []),
    ], after(20))).toEqual([]);
  });
  it("finds midnight Pacific in winter and summer", () => {
    expect(new Date(startOfDayPacific("2026-12-28")).toISOString()).toBe("2026-12-28T08:00:00.000Z");
    expect(new Date(startOfDayPacific("2026-07-04")).toISOString()).toBe("2026-07-04T07:00:00.000Z");
  });
});

describe("Today page reminder", () => {
  const says = (orders: AutoOrder[], now: Date) => harvestReminders(harvestDays(orders, now));
  it("names the day, the count and when it happens by itself, linked to the list", () => {
    const reminders = says([order("a", [line("1", PICK), line("2", null), line("3", null)])], after(20));
    expect(reminders).toEqual([{ date: "2026-12-28",
      text: "Double check the Mon, Dec 28 harvest list: 2 items not checked. Marked harvested automatically after Wed 2:00 PM" }]);
    const lines = todayLines({ today: "2026-12-15", pendingOrders: { today: 0, overdue: 0, upcoming: 0 }, nextDeliveryDate: null,
      sowingsToConfirm: 0, readySoon: 0, chefReplies: 0, receipts: { going: 0, missing: 0, sent: false }, harvestReminders: reminders });
    expect(lines).toEqual([expect.objectContaining({ href: "/admin/orders/2026-12-28", tone: "warn" })]);
  });
  it("says nothing for a list that completes itself, and speaks up when that fails", () => {
    const orders = [order("a", [line("1", PICK)])];
    expect(says(orders, after(13))).toEqual([]);
    expect(says(orders, after(24))[0].text).toContain("could not be completed automatically");
  });
});
