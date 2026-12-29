"use client";

import { useState } from "react";
import { MenuVisibility } from "@/app/admin/items/MenuVisibility";
import { DemandGrid, type Target } from "@/components/admin/microgreens/DemandGrid";
import { suggestTargets } from "@/lib/microgreens/demand-history";

const crop = {id:"pea",name:"Pea shoots",item_id:"shoots"};
const samples = suggestTargets([crop], ["2026-12-07","2026-12-14","2026-12-21"].map((delivery_date,i) => ({
  item_id:crop.item_id, unit:"lg", quantity:i+1, is_bonus:false,
  deliveries:{restaurant_id:"press",delivery_date,status:"closed"},
})));

export function Catalog() {
  const [item,setItem] = useState({id:crop.item_id,name:crop.name,is_event_item:false,is_press_bar_item:false,show_in_regular_menu:true});
  const [rows,setRows] = useState<Target[]>([]);
  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="font-display text-xl">{item.name}</h2>
      <p className="my-2 text-sm">Choose any combination of menus. Green buttons show where this item appears.</p>
      <MenuVisibility item={item} onPractice={(key,value)=>setItem({...item,[key]:value})} />
    </section>
    <section>
      <h2 className="mb-3 font-display text-xl">Microgreen demand</h2>
      <DemandGrid crops={[crop]} restaurants={[{id:"press",name:"PRESS"},{id:"understudy",name:"Understudy"}]}
        demand={rows} suggestions={samples} onPractice={setRows} />
    </section>
  </main>;
}
