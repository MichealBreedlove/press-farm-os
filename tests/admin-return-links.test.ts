import { describe, expect, it, vi } from "vitest";
import { deliveryListHref, orderListHref } from "@/lib/admin-order-links";
import OrderExplorerRedirect from "@/app/admin/orders/explorer/page";
import ExpensesRedirect from "@/app/admin/reports/expenses/page";

vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(href); } }));

describe("admin list and detail navigation", () => {
  it("restores the exact order day or pending list", () => {
    expect(orderListHref("2026-11-12", {})).toBe("/admin/orders?date=2026-11-12");
    expect(orderListHref("2026-11-12", {view:"pending", when:"overdue"}))
      .toBe("/admin/orders?view=pending&when=overdue");
    expect(orderListHref("2026-11-12", {view:"pending", when:["overdue","upcoming"]}))
      .toBe("/admin/orders?view=pending&when=all");
  });

  it("only returns to a matching delivery month", () => {
    const list = "/admin/orders?view=deliveries";
    expect(deliveryListHref("2026-11-12", "2026-11")).toBe(list + "&month=2026-11");
    for (const month of [undefined, ["2026-11"], "2026-12", "2026-13", "2026-11&view=explore"]) {
      expect(deliveryListHref("2026-11-12", month)).toBe(list);
    }
  });

  it("preserves the expense month on old bookmarks and skips invalid months", async () => {
    await expect(ExpensesRedirect({searchParams:Promise.resolve({month:"2026-11"})}))
      .rejects.toThrow(/^\/admin\/expenses\?month=2026-11$/);
    for (const month of [undefined, "2026-13", ["2026-11","2026-12"]]) {
      await expect(ExpensesRedirect({searchParams:Promise.resolve({month})})).rejects.toThrow(/^\/admin\/expenses$/);
    }
  });

  it("protects Explore from conflicting view parameters and round-trips the search", async () => {
    const filters = { period:"custom", from:"2026-11-01", to:"2026-11-30", restaurant:"PRESS", q:["peas & mint","other"] };
    const target = "/admin/orders?view=explore&period=custom&restaurant=PRESS&q=peas+%26+mint&from=2026-11-01&to=2026-11-30";
    await expect(OrderExplorerRedirect({searchParams:Promise.resolve({...filters,view:"deliveries"})}))
      .rejects.toThrow(target);
    expect(orderListHref("2026-11-12", {...filters, view:"explore", print:"1"})).toBe(target);
  });
});
