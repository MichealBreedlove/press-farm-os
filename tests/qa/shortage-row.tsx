import React, { useState } from "react";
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

function Sample() {
  const [line, setLine] = useState(item);
  return <main>
    <button onClick={() => setLine({ ...item, quantityRequested: 8, fieldVersion: version })}>Chef adds 3 lb</button>
    <button onClick={() => setLine({ ...line, packed: true })}>Pack item</button>
    <button onClick={() => window.dispatchEvent(new CustomEvent("pf:display-checks", { detail: { line: true } }))}>
      Show queued check
    </button>
    <InlineShortageRow orderId="order" orderItem={line} canEdit
      catalogItems={[{ id: "other", name: "Cherry", unit_type: "lbs" }]} />
  </main>;
}

createRoot(document.getElementById("root")!).render(<Sample />);
