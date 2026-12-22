import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { HarvestGrid } from "@/app/admin/orders/[date]/HarvestGrid";
import type { HarvestGridRow } from "@/lib/harvest";

const ids = ["279b42b0-a8da-4ecd-b2bd-8c828f837b80", "abf442b0-a8da-4ecd-b2bd-8c828f837b81"];
const row: HarvestGridRow = {
  itemId:"lettuce", name:"Gem lettuce", unit:"lbs", total:8, lineIds:ids,
  qtyByRestaurant:{ press:5, understudy:3 }, resolvedLineCount:2,
  lineStates:ids.map((id,i) => ({id,restaurantId:i ? "understudy":"press",picked:true,shorted:false,editable:true})),
};

createRoot(document.getElementById("root")!).render(
  <HarvestGrid captureDate="2027-01-06" restaurants={[{id:"press",name:"PRESS"},{id:"understudy",name:"Understudy"}]}
    categories={[{key:"herbs_leaves",rows:[row]}]} containers={[]} onToggleRow={() => undefined}
    lang={new URLSearchParams(location.search).has("es") ? "es":"en"}/>
);
