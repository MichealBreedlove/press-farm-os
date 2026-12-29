import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { HarvestClient, type HarvestExtra } from "@/app/harvest/HarvestClient";
import { useRouter as fixtureRouter } from "./harvest-stubs";
import { AdminHarvestChecklist } from "@/app/admin/orders/[date]/AdminHarvestChecklist";
import { aggregateHarvest } from "@/lib/harvest";
import { buildHandoffs } from "@/lib/field/handoffs";

export type Sample = { qty: number; credit: number; picked: boolean; version: string | null; extras?: HarvestExtra[] };
const day = "2026-12-22";
const actor = "00000000-0000-4000-8000-000000000001";
const query = new URLSearchParams(location.search);

const root = createRoot(document.getElementById("root")!);
// Extras use the same mounted form after a Next refresh. The other scenarios
// keep the full reload to exercise recovery from device storage.
if (query.has("extras")) {
  const router = fixtureRouter();
  router.refresh = () => { void mount(); };
}
async function mount() {
  const bridge = (window as Window & { fieldSnapshot?: () => Promise<Sample> }).fieldSnapshot;
  const state: Sample = bridge ? await bridge() : { qty: 5, credit: 0, picked: false, version: null };
  const signed = query.has("signed");
  const orders = ["PRESS","Understudy"].map((name,i) => ({
    id: "00000000-0000-4000-8000-00000000002" + i, status: "submitted", locked: signed && !i,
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
  const catalog = state.extras ? [{id:"00000000-0000-4000-8000-000000000050",name:"Basil",unit_type:"bu,lbs"}] : [];
  // In the manager test with extras, exercise the real request and refresh path.
  const deliveries = state.extras ? [{
    status:"open", restaurant_id:restaurants[1].id,
    delivery_items:state.extras.map(line => ({
      id:line.id, quantity:line.quantity, unit:line.unit, is_bonus:true, field_version:line.version,
      items:{...catalog[0],category:"herbs_leaves"},
    })),
  }] : signed ? [{restaurant_id:restaurants[0].id,status:"closed",closed_at:day,closed_by_name:"Casey"}] : [];
  root.render(query.has("admin") ?
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <AdminHarvestChecklist {...props} actor={actor} preview={!state.extras} handoffs={buildHandoffs(orders,deliveries)}
        extraOrders={state.extras && Object.fromEntries(orders.map(o => [o.restaurant.id,o.id]))}
        extraItems={catalog.map(item=>({...item,category:"herbs_leaves",default_price:null,unit_prices:null}))}
        edits={{catalog:[],lines:Object.fromEntries(orders.map(o => {
          const l = o.order_items[0];
          return [l.id,{orderId:o.id,canEdit:true,event:null,item:{
            id:l.id,itemName:l.availability_item.item.name,category:l.availability_item.item.category,
            unitType:l.unit_type,quantityRequested:l.quantity_requested,quantityFulfilled:null,
            isShorted:false,shortageReason:null,fieldVersion:l.field_version,notes:o.restaurant.name+" note",
          }}];
        }))}}
        lineOrders={Object.fromEntries(orders.map(o => [o.order_items[0].id, o.id]))} />
    </div> :
    <HarvestClient {...props} initialTab="harvest" today={day} dates={[day]} orderDates={[day]}
      invalidDate={false} ordersUnavailable={false} datesUnavailable={false} catalogUnavailable={false}
      extrasUnavailable={false} itemCount={itemCount} catalog={catalog}
      extrasByRestaurant={state.extras ? {[restaurants[0].id]:state.extras} : {}}
      todayTasks={[]} upcomingTasks={[]} doneTasks={[]} meId={actor} preview={false} />,
  );
}
void mount();
