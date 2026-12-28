import { expect, it } from "vitest";
import { aggregateHarvest } from "@/lib/harvest";
import { buildHandoffs, mayMark } from "@/lib/field/handoffs";
import { combineSheet } from "@/lib/field/sheet";

const restaurant = { id:"press",name:"PRESS" };
const item = { id:"b",name:"Basil",category:"herbs_leaves",unit_type:"bu" };
const line = { id:"line",quantity_requested:5,quantity_fulfilled:null,is_shorted:false,
  unit_type:"bu",availability_item:{item} };
const order = { id:"order",restaurant,status:"submitted",order_items:[line] };
const extra = { id:"bonus",quantity:3,unit:"bu",is_bonus:true,items:item };
const delivery = { restaurant_id:restaurant.id,status:"logged",delivery_items:[extra] };

it("combines same-pack extras with an ordered crop, retaining event lines and the original pick list",()=>{
  const orders=[order,{...order,id:"dinner",event_name:"Dinner",order_items:[{...line,id:"two"}]}];
  const original = aggregateHarvest(orders).categories;
  const sheet = combineSheet(original,buildHandoffs(orders,[delivery]));
  expect(sheet.sections[0].rows).toHaveLength(1);
  const row=sheet.sections[0].rows[0];
  expect(row).toMatchObject({total:10,lineIds:["line","two"],qtyByRestaurant:{press:10}});
  expect(sheet.allocations(row)).toHaveLength(3);
  expect(sheet.allocations(row).filter(a=>a.line.bonus)).toHaveLength(1);
  expect(sheet.total).toBe(3);
  expect(original[0].rows[0].total).toBe(10);
});

it("keeps substitutions and complete shortages accessible without adding phantom harvest rows",()=>{
  const shortage={...line,is_shorted:true,quantity_fulfilled:0};
  const orders=[{...order,order_items:[shortage,{...shortage,id:"two",replacement_label:"Mint",replacement_quantity:2,replacement_unit:"bu"}]}];
  const original=aggregateHarvest(orders).categories;
  const sheet=combineSheet(original,buildHandoffs(orders,[]));
  const row=sheet.sections[0].rows[0];
  expect(original).toEqual([]);
  expect(row.lineIds).toEqual([]);
  expect(sheet.total).toBe(1);
  expect(sheet.allocations(row).map(a=>mayMark(a.line,"pack"))).toEqual([false,true]);
  expect(sheet.pending(row)).toBe(true);
});

it("keeps packs distinct and preserves the receipt lock on extras",()=>{
  const groups=buildHandoffs([order],[{...delivery,closed_at:"today",closed_by_name:"Sample",delivery_items:[{...extra,unit:"lg"}]}]);
  const sheet=combineSheet(aggregateHarvest([order]).categories,groups);
  expect(sheet.sections[0].rows).toHaveLength(2);
  for (const row of sheet.sections[0].rows) {
    expect(sheet.pending(row)).toBe(false);
    expect(sheet.allocations(row)[0].group.signedBy).toBe("Sample");
  }
});

it("keeps picked and packed lines visible until delivered without waiting for receiver sign-off",()=>{
  for (const delivered of [false,true]) {
    const orders=[{...order,order_items:[{...line,picked_at:"now",packed_at:"now",dropped_at:delivered?"now":null}]}];
    const sheet=combineSheet(aggregateHarvest(orders).categories,buildHandoffs(orders,[]));
    expect(sheet.pending(sheet.sections[0].rows[0])).toBe(!delivered);
    expect(sheet.received).toBe(0);
  }
});
