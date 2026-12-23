import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CalendarClient } from "@/app/admin/calendar/CalendarClient";
import { CopySeason } from "@/app/admin/crop-plan/CopySeason";
import { ForageImage } from "@/app/admin/foraging-calendar/ForageImage";
import { WeeklyUpdateClient } from "@/app/admin/weekly-update/WeeklyUpdateClient";
import { monthKey, monthRange } from "@/lib/calendar";

function PhotoCard() {
  const [name, setName] = useState("First");
  return (
    <>
      <button onClick={() => setName("Second")}>Change species</button>
      <ForageImage commonName={name} cacheKey={name} alt={name} />
    </>
  );
}

function Fixture({ screen }: { screen: string | null }) {
  if (screen === "copy") {
    return <CopySeason plantings={[]} todayIso="2026-01-12" onAdded={() => {}} />;
  }
  if (screen === "photo") return <PhotoCard />;
  if (screen === "weekly") {
    return (
      <WeeklyUpdateClient
        settings={{}}
        farmId="qa"
        chefs={[]}
        liveData={{
          weekOfLabel: "December 21", generalNote: "", incoming: [],
          tasksCompleted: [], tasksUpcoming: [],
        }}
        draftData={null}
        weekAnchor="2026-12-21"
      />
    );
  }
  if (screen === "order-days" || screen === "orders-failed") {
    const date = "2026-01-15";
    const orders = ["Press", "Under-Study", "Press Bar", "Events"].map((restaurant, i) => ({
      id: "o" + i, restaurant, status: i < 2 ? "submitted" : "fulfilled",
      itemCount: i + 1, shortedCount: i === 0 ? 1 : 0, eventName: null, eventDate: null,
    }));
    return <CalendarClient todayIso="2026-01-12" initialDate={null} initialMonth={{
      year: 2026, month: 1, key: "2026-01", ...monthRange(2026, 1),
      ordersUnavailable: screen === "orders-failed",
      days: { [date]: {
        date, deliveryDate: null, availabilityPublished: false, notified: false,
        orders: screen === "order-days" ? orders : [],
        deliveries: [], tasks: [], notes: [], eventRequests: [], harvest: [], labor: null, plantings: [],
      } },
      restaurants: [], foraging: [], generatedAt: "2026-01-12T12:00:00Z",
    }} />;
  }
  return (
    <CalendarClient
      todayIso={screen === "other-month" ? "2026-02-12" : "2026-01-12"}
      initialDate={null}
      initialMonth={{
        year: 2026, month: 1, key: monthKey(2026, 1), ...monthRange(2026, 1),
        days: {}, restaurants: [], foraging: [], generatedAt: "2026-01-12T12:00:00Z",
      }}
    />
  );
}

const screen = new URLSearchParams(window.location.search).get("screen");
createRoot(document.getElementById("root")!).render(<Fixture screen={screen} />);
