import { addDays } from "@/lib/forecasting/dates";
import type { Ordered } from "@/lib/planning/requests";
import type { Field } from "@/lib/planning/supply";
import { fieldReview, type ReviewItem, type Harvest } from "./field";
import { kitchenReview } from "./demand";

export const today = "2026-08-03";
export const item: ReviewItem = {
  id:"basil", name:"Basil", unit_type:"bu", yield_unit:"bu", yield_per_row_ft:3, is_archived:false,
};
export const restaurants = [{ id:"a", slug:"press" }, { id:"b", slug:"understudy" }];

export function request(id: string, restaurant: string, day: string, qty: number): Ordered {
  return {
    id, quantity_requested:qty, quantity_fulfilled:null, is_shorted:false, unit_type:"bu", size_label:null,
    color_key:null, variety_key:null, menu_section:"regular", availability_items:{item_id:item.id},
    orders:{ delivery_date:day, status:day < today ? "fulfilled" : "submitted", restaurant_id:restaurant, event_date:null },
  };
}

export function exampleRecords() {
  const fields: Field[] = [], picks: Harvest[] = [];
  const amounts = [17,19,21,23,20,20,20,20];
  for (let i=0; i<=amounts.length; i++) {
    const start = addDays(today, (i-amounts.length)*7);
    const end = addDays(start, 5);
    const id = "plot-" + i;
    const finished = i < amounts.length;
    fields.push({ id, crop_name:item.name, item_id:item.id, variety:"Genovese", harvest_size:"full",
      harvest_start:start, harvest_end:end, termination_date:finished ? end : null, status:finished ? "terminated" : "harvesting",
      bed_feet:10, location_place:"Demo house", quantity:null, quantity_unit:null, location_quadrant:null, location_rows:null });
    picks.push({ id, planting_id:id, source:"manual", unit:"bu", quantity:finished ? amounts[i] : 4, harvested_on:start });
  }
  const orders: Ordered[] = [];
  for (let i=1; i<=12; i++) {
    const day = addDays(today, 2-i*7);
    orders.push(request("a-"+i,"a",day,10), request("b-"+i,"b",day,5));
  }
  orders.push(request("first","a",today,4), request("second","a",today,2),
    request("party","a",addDays(today,1),2), request("third","b",addDays(today,2),7));
  const events = [{ order_item_id:"party" }];
  return { fields, picks, orders, events };
}

export function exampleReview() {
  const { fields, picks, orders, events } = exampleRecords();
  return { today, field:fieldReview(today,[item],fields,picks),
    demand:kitchenReview(today,[item],restaurants,orders,events) };
}
