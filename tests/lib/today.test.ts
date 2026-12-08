import { describe, it, expect } from "vitest";
import { todayLines, daysToMonthEnd, type TodayInputs } from "@/lib/today";

const base: TodayInputs = {
  today: "2026-12-07",
  pendingOrders: 0,
  nextDeliveryDate: "2026-12-10",
  sowingsToConfirm: 0,
  readySoon: 0,
  chefReplies: 0,
  receipts: { going: 3, missing: 1, sent: false },
};

describe("todayLines", () => {
  it("is empty when nothing is waiting", () => {
    expect(todayLines(base)).toEqual([]);
  });

  it("lists only what has something to do, each with its page", () => {
    const lines = todayLines({ ...base, pendingOrders: 2, sowingsToConfirm: 1, readySoon: 3, chefReplies: 1 });
    expect(lines.map((l) => l.key)).toEqual(["orders", "sowings", "ready", "replies"]);
    expect(lines[0]).toMatchObject({ text: "2 orders to pick and pack", href: "/admin/orders/2026-12-10" });
    expect(lines[1].text).toContain("1 scheduled sowing to confirm");
    expect(lines[2].href).toBe("/admin/availability/2026-12-10");
    expect(lines[3].href).toBe("/admin/inbox");
  });

  it("falls back to the list pages with no delivery date", () => {
    const lines = todayLines({ ...base, nextDeliveryDate: null, pendingOrders: 1, readySoon: 1 });
    expect(lines.map((l) => l.href)).toEqual(["/admin/orders", "/admin/availability"]);
  });

  it("brings up receipts only in the month's last days, until sent", () => {
    expect(todayLines({ ...base, today: "2026-12-28" })).toEqual([]);
    const early = todayLines({ ...base, today: "2026-12-29" });
    expect(early).toHaveLength(1);
    expect(early[0]).toMatchObject({ key: "receipts", tone: "warn", href: "/admin/expenses/receipts?month=2026-12" });
    expect(early[0].text).toBe("December 2026 receipts are due to purchasing in 2 days — 3 ready, 1 with no receipt attached");
    expect(todayLines({ ...base, today: "2026-12-31" })[0].text).toContain("due to purchasing today");
    expect(todayLines({ ...base, today: "2026-12-31", receipts: { going: 3, missing: 0, sent: true } })).toEqual([]);
    expect(todayLines({ ...base, today: "2026-12-31", receipts: { going: 0, missing: 0, sent: false } })).toEqual([]);
  });

  it("counts days to the month's end", () => {
    expect(daysToMonthEnd("2027-02-26")).toBe(2);
    expect(daysToMonthEnd("2026-12-31")).toBe(0);
  });
});
