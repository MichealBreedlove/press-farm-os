import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { AvailabilityEditor } from "@/components/admin/AvailabilityEditor";
import { TasksClient } from "@/components/admin/tasks/TasksClient";
import { TaskBoardView } from "@/components/shared/TaskBoardView";
import { FarmTasks } from "@/app/harvest/FarmTasks";
import type { Item, AvailabilityItem, Restaurant } from "@/types";
import type { FarmTask } from "@/types/database";
import { crewTask, demoDay } from "../crew-day-fixture";
import { useRouter as fixtureRouter } from "./harvest-stubs";

// The fixture supplies fresh lists explicitly, including during a pending save.
fixtureRouter().refresh = () => {};
const restaurants = ["Press", "Understudy", "Press Bar", "Events"].map((name) => ({
  name, id: name.toLowerCase().replace(" ", "-"),
})) as Restaurant[];
const items = ["Basil", "Mint"].map((name) => ({
  id: name.toLowerCase(), name, category: "herbs_leaves", unit_type: "bu",
})) as Item[];
const menus = restaurants.map(({id}, index) => ({
  restaurant_id: id, item_id: index % 2 ? "mint" : "basil", status: "available",
  cycle_notes: "Notes for " + id,
})) as AvailabilityItem[];

function Crew() {
  const [rows, setRows] = useState([crewTask("row")]);
  const [done, setDone] = useState<ReturnType<typeof crewTask>[]>([]);
  return <>
    <button onClick={() => setRows([crewTask("row", { title: "Recheck carrots" })])}>Refresh list</button>
    <button onClick={() => {
      setRows([]);
      setDone([crewTask("row", { completed_at: demoDay + "T19:00:00Z" })]);
    }}>Show completed list</button>
    <FarmTasks today={demoDay} todayTasks={rows} upcomingTasks={[]} doneTasks={done} lang="en" meId="crew" />
  </>;
}

const assigned = [{...crewTask("assigned"), source: "manual", status: "open"}] as unknown as FarmTask[];
function Roster() {
  const [active, setActive] = useState(false);
  return <>
    <button onClick={() => setActive(!active)}>Change roster</button>
    <TasksClient initialToday={assigned} initialUpcoming={[]} initialDone={[]} initialDrafts={[]}
      people={active ? [{ id: "crew", name: "Sam", role: "harvester" }] : []}
      itemNames={{}} cropNames={{}} userNames={{}} ownerId={null} />
  </>;
}

const query = new URLSearchParams(location.search);
createRoot(document.getElementById("root")!).render(
  query.has("manage") ? <TaskBoardView today={demoDay} bilingual whoHasWhat manageBase="/receiver/tasks"
    board={{ todo: [crewTask("row")], upcoming: [], done: [crewTask("old", { completed_at: demoDay + "T19:00:00Z" })] }} /> :
  query.has("crew") ? <Crew /> : query.has("roster") ? <Roster /> :
    <AvailabilityEditor date={demoDay} restaurants={restaurants} items={items} availability={menus} />,
);
