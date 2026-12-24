"use client";

import { useState } from "react";
import CostsPanel from "@/app/admin/operations/CostsPanel";
import { costKey, cropCosts, type CostSetting } from "@/lib/operations/costs";
import { fieldMoney, kitchens, margins, type Portion } from "@/lib/reports/field";
import { ValueCosts } from "./Summary";

const end = "2026-12-23";
const month = end.slice(0, 7);
const basil = { id: "basil", name: "Basil" };
const radish = { id: "radish", name: "Radish" };
const deliveries = [
  { id: "1", restaurant_id: "a", restaurants: { name: "PRESS" }, delivery_date: end, total_value: 100 },
  { id: "2", restaurant_id: "b", restaurants: { name: "Understudy" }, delivery_date: end, total_value: 60 },
];
const portions: [typeof basil, number, typeof deliveries[number]][] = [
  [basil, 10, deliveries[0]], [basil, 2, deliveries[1]], [radish, 4, deliveries[1]],
];
const lines: Portion[] = portions.map(([items, quantity, delivery], i) => {
  return { id: String(i), items, item_id: items.id, line_total: quantity * 10, quantity, unit: "bu",
    is_bonus: false, deliveries: { ...delivery, status: "logged" } };
});
const settings: CostSetting[] = [{
  key: costKey(month, basil.id), value: JSON.stringify({labor: 35, other: 10, area: 25}), updated_at: end,
}];

export default function SampleCosts() {
  const [costs, setCosts] = useState(() => cropCosts(end, [basil,radish], lines, settings));
  const trial = costs.crops.flatMap(c => {
    const a = c.periods[month].allocation;
    return a ? [{key: costKey(month,c.id), value: JSON.stringify(a), updated_at: end}] : [];
  });
  return <main id="main" className="mx-auto max-w-3xl space-y-4 px-3 py-4 text-sm text-stone-900">
    <h1 className="font-serif text-4xl text-farm-green-dark">Farm finances</h1>
    <p>Sample records for December 2026. Try changing labor or supplies below to see how the crop margin changes.</p>
    <ValueCosts sample rolling={false} data={{
      kitchens: kitchens(deliveries), margins: margins(end, lines, trial), expenses: 1,
      money: fieldMoney(deliveries, [{amount: 85, category: "Supplies"}], []),
    }} />
    <CostsPanel data={costs} preview onChange={setCosts} />
  </main>;
}
