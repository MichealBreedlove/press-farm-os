import React from "react";
import "@/app/globals.css";
import { AdminSections } from "@/components/admin/AdminSections";
import type { Workspace } from "@/lib/admin-workspaces";
import { BottomNav } from "@/components/admin/BottomNav";
import { createRoot } from "react-dom/client";
import { EditOrderLink } from "@/app/admin/orders/[date]/EditOrderLink";
import { AdminOrderEditor } from "@/app/admin/orders/[date]/[orderId]/edit/AdminOrderEditor";
import { SetPasswordForm } from "@/app/set-password/SetPasswordForm";

const params = new URLSearchParams(window.location.search);
const view = params.get("view");
const original = "2026-12-21";
const moved = "2026-12-24";

if (view === "nav") {
  history.replaceState(null, "", "/admin/" + (params.get("area") ?? "calendar"));
  // Simulate the Next router keeping this layout mounted on the active link.
  document.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("a")) event.preventDefault();
  });
}
createRoot(document.getElementById("root")!).render(
  view === "sections" ? <AdminSections name={params.get("area") as Workspace}
    active={params.get("active") ?? "overview"} date="2026-12-30" /> :
  view === "nav" ? <BottomNav /> :
  view === "password" ? <SetPasswordForm defaultLang="en" /> :
  view === "editor" ? (
    <AdminOrderEditor
      orderId="fixture"
      isEventOrder={false}
      snapshot={{ date: original, revision: null, status: "submitted", notes: null, lines: { line: [2, null] } }}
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
