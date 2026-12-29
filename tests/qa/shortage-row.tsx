import React, { useState } from "react";
import { DemandGrid } from "@/components/admin/microgreens/DemandGrid";
import { MenuVisibility } from "@/app/admin/items/MenuVisibility";
import { AddExtraRow } from "@/app/admin/orders/[date]/AddExtraRow";
import { ExtrasList } from "@/app/admin/orders/[date]/ExtrasList";
import { useRouter as fixtureRouter } from "./harvest-stubs";
import { createRoot } from "react-dom/client";
import { InlineShortageRow } from "@/app/admin/orders/[date]/InlineShortageRow";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";

const version = "00000000-0000-4000-8000-000000000004";
const item = {
  id: "line", itemName: "Sungold", category: "fruit_veg", unitType: "lbs",
  quantityRequested: 5, quantityFulfilled: null, isShorted: false,
  shortageReason: null, fieldVersion: null as string | null, packed: false,
};

const extrasMode = new URLSearchParams(location.search).has("extras");
const catalog = new URLSearchParams(location.search).has("catalog");
if (extrasMode || catalog) fixtureRouter().refresh = () => {};

function Sample() {
  const [line, setLine] = useState(item);
  if (catalog) return <main>
    <MenuVisibility item={{id:"shoots",name:"Pea shoots"}} />
    <DemandGrid crops={[{id:"pea",name:"Pea shoots"}]} restaurants={[{id:"press",name:"PRESS"}]} demand={[]} />
  </main>;
  if (extrasMode) return <main>
    <ExtrasList orderId="kitchen" extras={[
      { id: "extra1", itemName: "Basil", quantity: 1, unit: "BU", version, locked: false },
      { id: "extra2", itemName: "Lime", quantity: 2, unit: "EA", version, locked: true },
    ]} />
    <AddExtraRow orderId="kitchen" allItems={[
      { id: "mint", name: "Mint", category: "herbs", unit_type: "bu,ea", default_price: null, unit_prices: null },
    ]} />
  </main>;
  return <main>
    <button onClick={() => setLine({ ...item, quantityRequested: 8, fieldVersion: version })}>Chef adds 3 lb</button>
    <button onClick={() => setLine({ ...line, packed: true })}>Pack item</button>
    <InlineShortageRow orderId="order" orderItem={line} canEdit
      catalogItems={[{ id: "other", name: "Cherry", unit_type: "lbs" }]} />
  </main>;
}

createRoot(document.getElementById("root")!).render(<Sample />);
