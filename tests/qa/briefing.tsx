import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { Briefing } from "@/app/admin/briefing/Briefing";
import { sampleBriefing } from "@/lib/briefing/sample";

const data = sampleBriefing();
const partial = new URLSearchParams(location.search).has("partial");
if (partial) {
  data.days = data.orders = null;
  data.alerts = data.alerts.filter(a => a.area === "Crew" || a.area === "Planting");
  data.warnings = ["Orders and harvest estimates could not load."];
}

createRoot(document.getElementById("root")!).render(<Briefing data={data} demo={!partial} />);
