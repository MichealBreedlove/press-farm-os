import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { OrderForm } from "@/components/order/OrderForm";
import { OrderReview } from "@/app/order/review/OrderReview";
import type { AvailabilityItemWithItem } from "@/types";
import { useRouter as fixtureRouter } from "./harvest-stubs";

localStorage.setItem("pressfarm_onboarding_seen_v1", "1");
const catalog = [{
  id: "basil", status: "available", limited_qty: null, item: {
    id: "crop", name: "Basil", category: "flowers", unit_type: "ea", default_price: 2,
    size: null, color: null, variety: null,
  },
}] as unknown as AvailabilityItemWithItem[];

function Fixture() {
  const [screen, setScreen] = useState("edit");
  const [revision, setRevision] = useState(1);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    Object.assign(fixtureRouter(), {
      push(url: string) {
        if (url.startsWith("/history")) setScreen("placed");
        else if (url === "/order/review") setScreen("review");
        else setScreen(url.includes("edit=") ? "edit" : "add");
      },
    });
  }, []);
  const editing = screen === "edit";
  return <>
    <button onClick={() => setHidden(true)}>Hide a saved line</button>
    <button onClick={() => setRevision(2)}>Another chef adds 3</button>
    <button onClick={() => setScreen("add")}>Switch to add</button>
    <button onClick={() => setScreen("edit")}>Switch to edit</button>
    {screen === "placed" ? <h1>Confirmed by server</h1> :
      screen === "review" ? <OrderReview actorId="chef-1" /> :
      <OrderForm actorId="chef-1" availabilityItems={catalog} restaurantName="PRESS" restaurantId="press"
        deliveryDate="2026-12-28" deliveryDateFormatted="December 28"
        editingOrderId={editing ? "order-1" : undefined}
        editingDropped={hidden ? ["Mint"] : []}
        editingOrderRevision={editing ? "v" + revision : null}
        initialQuantities={editing ? { basil: revision === 1 ? 5 : 8 } : {}}
        initialNotes={editing ? "Original" : ""}
        existingOrder={editing ? null : { id: "order-1", lineCount: 1 }} />}
  </>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
