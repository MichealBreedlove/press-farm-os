import React from "react";
import { createRoot } from "react-dom/client";
import { EditOrderLink } from "@/app/admin/orders/[date]/EditOrderLink";
import { AdminOrderEditor } from "@/app/admin/orders/[date]/[orderId]/edit/AdminOrderEditor";
import { SetPasswordForm } from "@/app/set-password/SetPasswordForm";

const view = new URLSearchParams(window.location.search).get("view");
const original = "2026-12-21";
const moved = "2026-12-24";

createRoot(document.getElementById("root")!).render(
  view === "password" ? <SetPasswordForm defaultLang="en" /> :
  view === "editor" ? (
    <AdminOrderEditor
      orderId="fixture"
      sourceDate={original}
      restaurantName="PRESS"
      currentDate={original}
      initialNotes=""
      initialLines={[{
        id: "line", itemName: "Kale", category: "Greens", unit: "lbs",
        sizeLabel: null, sizeOptions: [], isEvent: false, quantity: 2,
      }]}
      catalog={[]}
      deliveryDates={[
        { date: original, label: "Monday", orderingOpen: true },
        { date: moved, label: "Thursday", orderingOpen: true },
      ]}
    />
  ) : <EditOrderLink href="?view=editor#items" />
);
