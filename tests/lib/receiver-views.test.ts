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


it("shows every order, event set-asides, exact differences and sign-off progress by kitchen", () => {
  const item = { id: "crop", name: "Kale Mix", unit_type: "lg" };
  const orderLine = (id: string, n: number, received_at: string | null) => ({
    id, availability_items: { items: item }, quantity_requested: n,
    quantity_fulfilled: n, unit_type: "lg", received_at,
  });
  const orders = [
    { restaurant_id: "press", freeform_notes: "Regular note", order_items: [orderLine("a", 5, "2026-12-20T12:00:00Z")] },
    { restaurant_id: "press", event_date: "2026-12-20", freeform_notes: "Event note", order_items: [orderLine("b", 3, null)] },
  ];
  const deliveries = [{ id: "d", restaurant_id: "press", delivery_items: [{ id: "log", items: item, unit: "lg", quantity: 8 }] }];
  const html = renderToStaticMarkup(createElement(ReceiverClient, { selectedDate: "2026-12-20", dates: [], restaurants: [{ id: "press", name: "PRESS" }], orders, deliveries }));
  expect(html).toContain("Choose a kitchen to check in");
  expect(html).toContain("Regular note");
  expect(html).toContain("Event note");
  expect(html).toContain("For Events");
  expect(html).toContain('aria-valuenow="50"');
  expect(html).toContain("To verify (1)");
  expect(html).toContain("Verify: Kale Mix, 3 LG");
  expect(html).toContain('aria-checked="true"');
  expect(html).toContain('aria-checked="false"');
});

it("shows substitutes on the original check only and ignores inactive orders in both receiver views", async()=>{
  const item={id:"crop",name:"Basil",unit_type:"bu"};
  const line={id:"line",availability_items:{items:item},quantity_requested:5,quantity_fulfilled:2,unit_type:"bu",
    is_shorted:true,shortage_reason:"Low yield",replacement_label:"Mint",replacement_quantity:3,replacement_unit:"bu"};
  const tables={restaurants:[{id:"k",name:"PRESS"}],deliveries:[],orders:["in_progress","cancelled","draft"].map(status=>({
    restaurant_id:"k",status,order_items:[{...line,id:status}],freeform_notes:status==="in_progress"?null:"Inactive note",
  }))};
  from.mockImplementation((table:keyof typeof tables)=>({
    select(fields:string) {
      if (table==="orders") expect(fields).toContain("replacement_quantity");
      return this;
    },
    not(){return this;},order(){return {data:tables[table]};},eq(){return {data:tables[table]};},
  }));
  const date="2026-12-29";
  const [block]=await buildReceiverBlocks(date);
  expect(block.lines).toMatchObject([{substitute:"3 BU Mint",status:"short",delivered:2,ordered:5}]);
  const html=renderToStaticMarkup(createElement(ReceiverClient,{...tables,selectedDate:date,dates:[]}));
  expect(html).not.toContain("Inactive note");
  expect(html.match(/Substitute: 3 BU Mint/g)).toHaveLength(1);
});
