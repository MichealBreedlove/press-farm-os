import { expect, it } from "vitest";
import { aggregateHarvest, crewSubstitutions, harvestEditableIds } from "@/lib/harvest";

const date = "2027-01-13";
const line = {
  id: "first", quantity_requested: 5, quantity_fulfilled: 0, is_shorted: true, unit_type: "bu",
  availability_item: {item:{id:"basil",name:"Basil",category:"herbs_leaves"}},
  variety_key:"Genovese", size_label:"Baby", color_key:"Purple",
  replacement_label: " Mint ", replacement_quantity: null, replacement_unit: "lg",
  notes: "Private", shortage_reason: "Private", unit_price: 19,
};
const order = { delivery_date:date, status:"submitted", restaurant:{id:"press",name:"PRESS"}, order_items:[line] };

it("shows only recorded substitutions for this day and suppresses unspecified amounts and private fields", () => {
  const orders = [
    order, { ...order, delivery_date:"2027-01-14" }, { ...order, status:"cancelled" }, { ...order, status:"draft" },
    { ...order, order_items:[{ ...line, is_shorted:false }, { ...line, replacement_label:"  " }] },
  ];
  expect(crewSubstitutions(orders,date)).toEqual([{
    id:"first", kitchen:"PRESS", crop:"Basil · Baby · Genovese · Purple",
    requested:5, filled:0, unit:"BU", replacement:"Mint", amount:null, replacementUnit:"",
  }]);
  expect(aggregateHarvest([order]).itemCount).toBe(0);
});

it("retains exact amounts from separate orders without adding pickable lines or changing other kitchens", () => {
  const event = { ...order, order_items:[{ ...line, id:"event", quantity_fulfilled:1,
    replacement_quantity:0.25, replacement_unit:"lb" }] };
  const under = { ...order, restaurant:{id:"under",name:"Understudy"},
    order_items:[{ ...line, id:"other", quantity_fulfilled:null, is_shorted:false, replacement_label:null }] };
  const orders = [order,event,under];
  expect(crewSubstitutions(orders,date)).toMatchObject([
    {id:"first",kitchen:"PRESS",amount:null}, {id:"event",kitchen:"PRESS",filled:1,amount:0.25,replacementUnit:"LB"},
  ]);
  const sheet = aggregateHarvest(orders);
  expect(sheet.itemCount).toBe(1);
  const [row] = sheet.categories[0].rows;
  expect(row.total).toBe(6);
  expect(row.qtyByRestaurant).toEqual({press:1,under:5});
  expect(harvestEditableIds(row)).toEqual(["other"]);
});
