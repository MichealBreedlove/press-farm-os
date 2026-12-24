import { AdminHarvestChecklist } from "@/app/admin/orders/[date]/AdminHarvestChecklist";
import { aggregateHarvest } from "@/lib/harvest";
import { buildHandoffs } from "@/lib/field/handoffs";

export function Packing() {
  const crop = { id:"sample-basil", name:"Basil", category:"herbs_leaves", unit_type:"bu" };
  const orders = ["PRESS","Understudy"].map((name,i) => ({
    id:"order-" + i, status:"submitted", restaurant:{id:"kitchen-" + i,name},
    order_items:[{id:"basil-" + i, quantity_requested:i ? 8 : 10, quantity_fulfilled:null,
      is_shorted:false, unit_type:"bu", availability_item:{ item:crop }}],
  }));
  const { categories, containers, restaurantsInPlay } = aggregateHarvest(orders);
  return <main id="main" className="mx-auto max-w-3xl space-y-5 px-4 py-6">
    <h1 className="text-2xl font-semibold text-farm-dark">Harvest &amp; Packing</h1>
    <AdminHarvestChecklist date="2027-01-13" actor="practice" revision="practice" preview
      extraOrders={Object.fromEntries(orders.map(o=>[o.restaurant.id,o.id]))}
      extraItems={[crop,{...crop,id:"sample-mint",name:"Mint",unit_type:"bu,lg"}].map(i=>({...i,default_price:null,unit_prices:null}))}
      handoffs={buildHandoffs(orders,[])} restaurants={restaurantsInPlay} categories={categories} containers={containers}
      lineOrders={Object.fromEntries(orders.map(o => [o.order_items[0].id,o.id]))}
      edits={{catalog:[],lines:Object.fromEntries(orders.map(o => {
        const line = o.order_items[0];
        return [line.id,{orderId:o.id,canEdit:false,event:null,item:{
          id:line.id,itemName:crop.name,category:crop.category,unitType:crop.unit_type,
          quantityRequested:line.quantity_requested,quantityFulfilled:null,isShorted:false,
          shortageReason:null,fieldVersion:null,
        }}];
      }))}} />
  </main>;
}
