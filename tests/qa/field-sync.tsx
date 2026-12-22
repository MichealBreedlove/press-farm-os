import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { HarvestClient } from "@/app/harvest/HarvestClient";
import { AdminHarvestChecklist } from "@/app/admin/orders/[date]/AdminHarvestChecklist";
import { aggregateHarvest } from "@/lib/harvest";
import { buildHandoffs } from "@/lib/field/handoffs";

export type Sample = { qty: number; credit: number; picked: boolean; version: string | null };
const day = "2026-12-22";
const actor = "00000000-0000-4000-8000-000000000001";
const query = new URLSearchParams(location.search);

/** The test router reloads the document on refresh. Read the simulated server
 * snapshot again without loading an app API, session or real order. */
async function mount() {
  const bridge = (window as Window & { fieldSnapshot?: () => Promise<Sample> }).fieldSnapshot;
  const state = bridge ? await bridge() : { qty: 5, credit: 0, picked: false, version: null };
  const orders = ["PRESS","Understudy"].map((name,i) => ({
    id: "00000000-0000-4000-8000-00000000002" + i, status: "submitted",
    restaurant: {id:"00000000-0000-4000-8000-00000000003" + i, name},
    order_items: [{
      id: "00000000-0000-4000-8000-00000000001" + i,
      quantity_requested: i ? 2 : state.qty, quantity_fulfilled: null, is_shorted: false, unit_type: "lbs",
      picked_at: !i && state.picked ? day + "T16:00:00Z" : null,
      field_version: i ? null : state.version, pick_credit: i ? 0 : state.credit,
      availability_item: { item: {
        id: "00000000-0000-4000-8000-000000000042", name: "Sungold", category: "fruit_veg", unit_type: "lbs",
      } },
    }],
  }));
  const { categories, containers, itemCount } = aggregateHarvest(orders);
  const restaurants = orders.map(o => ({...o.restaurant,orderId:o.id}));
  const props = {date:day, restaurants, categories, containers, revision:state.version ?? "original"};
  createRoot(document.getElementById("root")!).render(query.has("admin") ?
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <AdminHarvestChecklist {...props} actor={actor} preview handoffs={buildHandoffs(orders,[])}
        lineOrders={Object.fromEntries(orders.map(o => [o.order_items[0].id, o.id]))} />
    </div> :
    <HarvestClient {...props} initialTab="harvest" today={day} dates={[day]} orderDates={[day]}
      invalidDate={false} ordersUnavailable={false} datesUnavailable={false} catalogUnavailable={false}
      extrasUnavailable={false} itemCount={itemCount} catalog={[]} extrasByRestaurant={{}}
      todayTasks={[]} upcomingTasks={[]} doneTasks={[]} meId={actor} preview={false} />,
  );
}
void mount();
