import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import DeliveryLogForm from "@/app/admin/deliveries/[date]/DeliveryLogForm";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

it("seeds a new Events delivery with every eligible order and its price", () => {
  const order = (id: string, qty: number, price: number, status = "submitted", kitchen = "e") => ({
    id, restaurant_id: kitchen, status, order_items: [{
      item_id: "b", quantity_ordered: qty, quantity_fulfilled: null, unit: "bu", unit_price: price,
    }],
  });
  const html = renderToStaticMarkup(
    <DeliveryLogForm date="2026-12-21" restaurants={[{ id:"e",name:"Events" }]}
      items={[{ id:"b",name:"Basil",category:"fruit_veg",unit_type:"bu",default_price:1 }]}
      existingDeliveries={[]}
      orders={[order("one",2,10),order("two",3,11),order("three",2,7,"cancelled"),order("four",2,7,"submitted","elsewhere")]} />,
  );
  expect(html.match(/aria-label="Remove Basil"/g)).toHaveLength(2);
  expect(html).toContain("$53.00");
});
