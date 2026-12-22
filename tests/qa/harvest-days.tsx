import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { HarvestClient } from "@/app/harvest/HarvestClient";
import type { HarvestGridRow } from "@/lib/harvest";

const query = new URLSearchParams(window.location.search);
const today = "2026-12-21";
const next = "2026-12-31";
const date = query.get("date") || today;
const sample = query.get("sample");
const unavailable = sample === "error";
const short = sample === "short";
const hasOrder = !unavailable && (short || date === next);
const hasCrop = hasOrder && !short;
const row: HarvestGridRow = {
  itemId:"lettuce", name:"Gem lettuce", unit:"lbs", total:4, lineIds:["line"],
  qtyByRestaurant:{press:4}, resolvedLineCount:0,
  lineStates:[{id:"line",restaurantId:"press",picked:false,shorted:false,editable:true}],
};

createRoot(document.getElementById("root")!).render(
  <HarvestClient
    today={today} date={date} dates={[today,"2026-12-24",next]}
    initialTab={query.get("tab") === "tasks" || !query.has("tab") && !query.has("date") ? "tasks" : "harvest"}
    orderDates={short ? [today] : [next]} datesUnavailable={false} invalidDate={sample === "invalid"}
    ordersUnavailable={unavailable} extrasUnavailable={sample === "extras"} catalogUnavailable={false}
    restaurants={hasOrder ? [{id:"press",name:"PRESS",orderId:"sample-order"}] : []}
    categories={hasCrop ? [{key:"herbs_leaves",rows:[row]}] : []}
    itemCount={hasCrop ? 1 : 0} containers={[]} extrasByRestaurant={{}} catalog={[]}
    todayTasks={[]} upcomingTasks={[]} doneTasks={[]} meId="crew"
  />,
);
