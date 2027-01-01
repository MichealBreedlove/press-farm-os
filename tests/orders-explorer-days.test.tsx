import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ExplorerView } from "@/app/admin/orders/ExplorerView";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

const monday = "2026-12-21";
const thursday = "2026-12-24";
function order(id: string, restaurant: string, status: string, date = monday) {
  return { id, restaurant_id: restaurant, restaurants: { name: restaurant }, delivery_date: date, status };
}

const orders = [
  order("p1", "Press", "submitted"),
  order("p2", "Press", "in_progress"),
  order("u1", "Understudy", "fulfilled"),
  order("u2", "Understudy", "submitted", thursday),
  order("d1", "Press", "draft", "2026-12-25"),
  order("c1", "Understudy", "cancelled", "2026-12-26"),
  order("empty", "Press", "draft", "2026-12-27"),
];
function item(name: string) {
  return { id: name, name, unit_type: "bu", category: "herbs_leaves" };
}
function line(id: string, name: string, qty: number) {
  return {
    order_id: id, quantity_requested: qty, availability_items: { items: item(name) },
    restaurant_id: orders.find(o => o.id === id)!.restaurant_id,
  };
}
const tables: Record<string, { restaurant_id: string; [field: string]: unknown }[]> = {
  restaurants: [],
  orders,
  order_items: [
    line("p1", "Green basil", 2), line("p1", "Purple basil", 3),
    line("p2", "Green basil", 4), line("u1", "Green basil", 5),
    line("u2", "Mint", 1), line("d1", "Green basil", 50), line("c1", "Mint", 60),
  ],
  delivery_items: [{ restaurant_id: "Press", items: item("Green basil"), quantity: 7, line_total: 21 }],
};

// Exercise the real server view, including its cross-kitchen date unions and item search.
function from(table: string) {
  let rows = tables[table]!;
  return {
    data: rows,
    select() { return this; },
    gte() { return this; },
    lte() { return this; },
    order() { return this; },
    eq(field: string, value: string) {
      expect(field).toMatch(/restaurant_id$/);
      rows = rows.filter(o => o.restaurant_id === value);
      return this;
    },
    range(lo: number, hi: number) {
      return { data: rows.slice(lo, hi + 1), error: null };
    },
  };
}

async function explore(filters: { q?: string; restaurant?: string } = {}) {
  const searchParams = { period: "custom", from: monday, to: "2026-12-27", ...filters };
  const html = renderToStaticMarkup(await ExplorerView({ searchParams }));
  return { html, text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ") };
}

describe("Order days in Explore", () => {
  it("keeps two Press orders and an Understudy order on Monday plus Thursday", async () => {
    const { html, text } = await explore();
    expect(text).toContain("2 Order days 15 Qty Ordered 7 Brought In $21.00 Revenue");
    expect(text).toContain("2 order days · Kitchen orders (4)");
    expect(text).toContain("Green basil 1 order day · 11 req");
    expect(html.match(/href="\/admin\/orders\/2026-12-21\?view=explore&amp;period=custom&amp;from=2026-12-21&amp;to=2026-12-27"/g)).toHaveLength(3);
    expect(text).toContain("Drafts and cancellations");
    expect(text).toContain("cancelled");
    expect(text).toContain("No line items.");
  });

  it("counts two matching items only once per day while preserving the whole period below", async () => {
    const { text } = await explore({ q: "BASIL" });
    expect(text).toContain("1 Order days 14 Qty Ordered 7 Brought In $21.00 Revenue");
    expect(text).toContain("2 order days · Kitchen orders (4)");
  });

  it("retains multiple orders from the selected kitchen on the same day", async () => {
    const { text } = await explore({ restaurant: "Press" });
    expect(text).toContain("1 Order days 9 Qty Ordered");
    expect(text).toContain("1 order day · Kitchen orders (2)");
    expect(text).not.toContain("cancelled");
  });
});
