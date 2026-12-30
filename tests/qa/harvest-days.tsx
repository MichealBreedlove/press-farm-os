import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { crewTask } from "../crew-day-fixture";
import { HarvestClient } from "@/app/harvest/HarvestClient";
import { aggregateHarvest, crewSubstitutions } from "@/lib/harvest";

const query = new URLSearchParams(window.location.search);
const today = "2026-12-21";
const next = "2026-12-31";
const date = query.get("date") || today;
const sample = query.get("sample");
const unavailable = sample === "error";
const short = sample === "short";
const mixed = sample === "partial";
const replaced = sample === "replaced";
const line = {
  id:"line", quantity_requested:4, quantity_fulfilled:null, is_shorted:false, unit_type:"lbs",
  availability_item:{item:{id:"lettuce", name:"Gem lettuce", category:"herbs_leaves"}},
};
const press = {
  restaurant:{id:"press",name:"PRESS"}, status:"submitted", delivery_date:next,
  order_items:[line],
};
const orders = [
  { ...press, delivery_date:short ? today : next, order_items:[{
    ...line, is_shorted:short || mixed || replaced,
    quantity_fulfilled:mixed ? 2 : replaced || short ? 0 : null,
    replacement_label:replaced ? "Arugula" : mixed ? "Butter lettuce" : null,
    replacement_unit:"bu", replacement_quantity:mixed ? 3 : null,
  }] },
  ...(mixed ? [{
    ...press, restaurant:{id:"us",name:"Understudy"},
    order_items:[{...line, id:"other", quantity_requested:5}],
  }] : []),
];
const selected = unavailable ? [] : orders.filter(order => order.delivery_date === date);
const sheet = aggregateHarvest(selected);

createRoot(document.getElementById("root")!).render(
  <HarvestClient
    today={today} date={date} dates={[today,"2026-12-24",next]}
    initialTab={query.get("tab") === "tasks" || !query.has("tab") && !query.has("date") ? "tasks" : "harvest"}
    orderDates={short ? [today] : [next]} datesUnavailable={false} invalidDate={sample === "invalid"}
    ordersUnavailable={unavailable} extrasUnavailable={sample === "extras"} catalogUnavailable={false}
    restaurants={sheet.restaurantsInPlay.map(r => ({...r, orderId:"sample-" + r.id}))}
    categories={sheet.categories} substitutions={crewSubstitutions(orders,date)} preview={mixed || replaced}
    itemCount={sheet.itemCount} containers={sheet.containers} extrasByRestaurant={{}} catalog={[]}
    todayTasks={sample==="crew" ? [crewTask("row",{due_date:today})] : []} upcomingTasks={[]}
    doneTasks={sample==="crew" ? [crewTask("micro",{title:"Microgreens",is_microgreen:true,completed_at:today+"T16:00:00Z"})] : []} meId="crew"
  />,
);
