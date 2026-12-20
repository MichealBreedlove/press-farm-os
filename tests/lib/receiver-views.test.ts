import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ReceiverClient } from "@/app/receiver/ReceiverClient";
import { buildReceiverBlocks } from "@/lib/receiver-notify";

// Render only. Never connect to Supabase, check a line or send a message.
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));
vi.mock("@/lib/resend/client", () => ({ safeResendSend: vi.fn() }));
vi.mock("@/emails/receiver-daily", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/flower-images", () => ({ getItemImageUrl: () => null }));

it("shows the same quantity on the dashboard and in the receiver email data for each kitchen", async () => {
  const date = "2026-01-01";
  const item = { id: "crop", name: "Kale Mix", unit_type: "lg" };
  const restaurants = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
  const orders = restaurants.map(({ id }) => ({
    restaurant_id: id,
    order_items: [{
      id: "o-" + id, availability_items: { items: item }, quantity_requested: 8,
      quantity_fulfilled: 8, unit_type: "lg", size_label: "Large",
    }],
  }));
  const regular = { id: "regular", items: item, quantity: 8, unit: "lg", size_label: "Large" };
  const bonus = { id: "extra", items: item, quantity: 8, unit: "lg", is_bonus: true };
  const deliveries = [
    { id: "d1", restaurant_id: "a", delivery_items: [regular] },
    { id: "d2", restaurant_id: "b", delivery_items: [{ ...regular, id: "regular2" }, bonus] },
  ];
  const tables = { restaurants, orders, deliveries };
  from.mockImplementation((table: keyof typeof tables) => ({
    select: (fields: string) => {
      if (table === "deliveries") {
        expect(fields).toContain("is_bonus");
        expect(fields).toContain("size_label");
      }
      return {
        not() { return this; },
        order: () => ({ data: tables[table] }),
        eq: () => ({ data: tables[table] }),
      };
    },
  }));
  const summary = await buildReceiverBlocks(date);
  expect(summary.map((block) => block.lines.map((line) => line.delivered))).toEqual([[8], [16]]);

  const html = renderToStaticMarkup(createElement(ReceiverClient, { ...tables, selectedDate: date, dates: [] }));
  const text = html.replace(/<[^>]*>/g, "");
  expect(text.match(/Delivered \d+ \/ ordered 8 LG/g)).toEqual([
    "Delivered 8 / ordered 8 LG",
    "Delivered 16 / ordered 8 LG",
  ]);
});
