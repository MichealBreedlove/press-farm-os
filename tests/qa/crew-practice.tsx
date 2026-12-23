import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { Practice } from "@/app/practice/Practice";
import { FarmTasks } from "@/app/harvest/FarmTasks";
import { crewTask, demoDay } from "../crew-day-fixture";

const query = new URLSearchParams(window.location.search);
const lang = query.get("lang") === "es" ? "es" : "en";
createRoot(document.getElementById("root")!).render(
  query.has("tasks") ? <div className="p-4" lang={lang}><FarmTasks
    lang={lang} today={demoDay} meId="crew" upcomingTasks={[]} doneTasks={[]}
    todayTasks={[
      crewTask("urgent", { priority: 1 }),
      crewTask("shared", { title: "Water basil", title_es: "Regar albahaca", location_place: "greenhouse",
        location_quadrant: null, location_rows: null, type: "maintenance", assignee_ids: [], assignee_names: [] }),
      crewTask("other", { title:"Another assignment", title_es:"Otra tarea", assignee_ids:["other"], assignee_names:["Lee"] }),
    ]}
  /></div> : <Practice initialLang={lang} />,
);
