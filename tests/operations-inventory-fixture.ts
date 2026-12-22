import { applyChange, type InventoryData } from "../src/lib/operations/inventory";

export function demoInventory():InventoryData {
  const stock = applyChange(null, {
    id:"00000000-0000-4000-8000-000000000001", revision:0, action:"create", amount:4,
    name:"Potting mix", unit:"bags", threshold:4, site:"greenhouse", category:"Supply",
  }, "Practice manager", "2026-12-21T17:00:00Z");
  return { stock:[stock], seeds:[{ id:"demo", name:"Basil seed", quantity:30, unit:"g", low:false }] };
}
