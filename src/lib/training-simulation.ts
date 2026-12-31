import { aggregateHarvest, harvestEditableIds, type HarvestGridRow, type HarvestOrder, type HarvestOrderItem } from "@/lib/harvest";
import { buildKitchenReceiving } from "@/lib/receiver-lines";
import { pendingOrderDays } from "@/lib/today";
import type { ItemCategory, UnitType } from "@/types";

/** Fictional training data. No Supabase, API, email, storage or production credentials. */
export const DEMO_DATE = "2027-01-07";
export const DEMO_KITCHENS = [
  { id: "demo-press", name: "PRESS" },
  { id: "demo-understudy", name: "Understudy" },
  { id: "demo-bar", name: "PRESS Bar" },
  { id: "demo-events", name: "Events" },
] as const;
const catalog: readonly [string, ItemCategory, UnitType][] = [
  ["Sungold tomatoes","fruit_veg","lbs"],["Red currant tomatoes","fruit_veg","pt"],["Early Girl tomatoes","fruit_veg","lbs"],
  ["Patty pan squash","fruit_veg","lbs"],["Zephyr squash","fruit_veg","lbs"],["Fairytale eggplant","fruit_veg","lbs"],
  ["Cucumbers","fruit_veg","lbs"],["Hakurei turnips","fruit_veg","bu"],["French breakfast radishes","fruit_veg","bu"],
  ["Carrots","fruit_veg","bu"],["Nardello peppers","fruit_veg","lbs"],["Habanada peppers","fruit_veg","lbs"],
  ["Genovese basil","herbs_leaves","bu"],["Greek basil","herbs_leaves","bu"],["Purple ball basil","herbs_leaves","bu"],
  ["Mint","herbs_leaves","bu"],["Parsley","herbs_leaves","bu"],["Dill","herbs_leaves","bu"],
  ["Anise hyssop","herbs_leaves","bu"],["Cilantro","herbs_leaves","bu"],
  ["Gem marigolds","flowers","sm"],["Borage flowers","flowers","sm"],["Nasturtium flowers","flowers","sm"],
  ["Calendula petals","flowers","sm"],["Chive blossoms","flowers","sm"],["Squash blossoms","flowers","ea"],
  ["Amaranth microgreens","micros_leaves","sm"],["Radish microgreens","micros_leaves","sm"],
  ["Pea shoots","micros_leaves","lg"],["Mustard microgreens","micros_leaves","sm"],
];
const iso = "2027-01-07T17:00:00Z";
export const DEMO_SHORT_ID = "demo-press-0";
export const DEMO_EXTRA_ID = "demo-extra-mint";
export const DEMO_ADD_ON = 4;
export const DEMO_BASE = 5;
type DemoOrder = HarvestOrder & { id: string; delivery_date: string; event_date?: string; restaurant: {id:string; name:string}; order_items: HarvestOrderItem[] };
export type DemoState = { picked: Record<string, boolean>; shortage: boolean; extra: boolean };
export const emptyDemoState = (): DemoState => ({picked:{}, shortage:false, extra:false});

function line(kitchen: number, crop: number, state: DemoState): HarvestOrderItem {
  const [name, category, unit_type] = catalog[crop];
  const id = DEMO_KITCHENS[kitchen].id + "-" + crop;
  // Two chefs contributed independently to the same PRESS order. Their
  // overlapping Sungold line is represented by the expected merged quantity.
  const requested = id === DEMO_SHORT_ID ? DEMO_BASE + DEMO_ADD_ON : 2 + ((crop + kitchen * 3) % 9);
  const short = id === DEMO_SHORT_ID && state.shortage;
  return { id, quantity_requested: requested, quantity_fulfilled: short ? requested - 2 : null,
    is_shorted: short, unit_type, picked_at: state.picked[id] && !short ? iso : null,
    availability_item: { item: {id:"demo-crop-"+crop, name, category, unit_type} } };
}
export function demoOrders(state: DemoState = emptyDemoState()): DemoOrder[] {
  return DEMO_KITCHENS.flatMap((restaurant,kitchen) => {
    const lines = catalog.map((_, crop) => line(kitchen,crop,state));
    const root = {status:"submitted", restaurant:{...restaurant}, delivery_date:DEMO_DATE};
    // Two different event submissions for one delivery date.
    return kitchen === 3 ? [
      {...root,id:"demo-events-a",event_date:"2027-01-08",order_items:lines.slice(0,15)},
      {...root,id:"demo-events-b",event_date:"2027-01-09",order_items:lines.slice(15)},
    ] : [{...root,id:restaurant.id+"-order",order_items:lines}];
  });
}
export function demoHarvest(state: DemoState) {
  return aggregateHarvest(demoOrders(state));
}
/** Uses the same editable-ID logic as the live checklist, without persistence. */
export function demoToggle(state: DemoState, row: HarvestGridRow, next: boolean): DemoState {
  const picked = {...state.picked};
  for (const id of harvestEditableIds(row)) picked[id] = next;
  return {...state,picked};
}
export function demoOrderCount() {
  const counts = pendingOrderDays(demoOrders(),DEMO_DATE);
  return counts.today + counts.upcoming + counts.overdue;
}
/** Exact receiving reconciliation against fictional physical drop-off logs. */
export function demoReceiving(state: DemoState, id: string, verified: Record<string,boolean> = {}) {
  const orders = demoOrders(state).filter(o=>o.restaurant.id===id);
  const items = orders.flatMap(o=>o.order_items);
  const entries = items.map(o => ({
    id: "delivery-"+o.id, items:o.availability_item!.item!, unit:o.unit_type,
    quantity:o.is_shorted ? o.quantity_fulfilled ?? 0 : o.picked_at ? o.quantity_requested ?? 0 : 0,
    is_bonus:false,
  }));
  const extraCrop = catalog[15];
  const deliveryItems = [
    ...entries,
    ...(state.extra && id === "demo-bar" ? [{id:DEMO_EXTRA_ID, items:{id:"demo-crop-15",name:extraCrop[0],unit_type:extraCrop[2]},unit:extraCrop[2],quantity:3,is_bonus:true,added_as_extra:true,received_at:verified[DEMO_EXTRA_ID] ? iso : null}] : []),
  ];
  return buildKitchenReceiving(orders.map(o=>({...o,order_items:o.order_items.map(i=>({
    ...i, id:i.id!, quantity_requested:i.quantity_requested??0, is_shorted:!!i.is_shorted,
    availability_items:{items:i.availability_item!.item!},
    received_at:verified[i.id!] ? iso : null,
    shortage_reason:i.is_shorted ? "Fictional crop shortage" : null,
  }))})),{delivery_items:deliveryItems});
}
export function demoCanSend(state: DemoState) {
  const h = demoHarvest(state);
  return h.resolvedLines === h.totalLines && h.totalLines > 0;
}

/** Locations are invented for practice, never field directions for actual work. */
export function demoSources(lang: "en" | "es") {
  return Object.fromEntries(catalog.map(([,category],i)=>["demo-crop-"+i,{
    where:[category === "micros_leaves" ? (lang==="es"?"Invernadero de prueba":"Demo greenhouse") : (lang==="es"?"Fila de prueba ":"Demo row ")+(i+1)],
    noneInHarvest:false,
  }]));
}
