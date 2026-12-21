import React from "react";
import {createRoot} from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import {SimulationClient} from "@/app/admin/training-simulation/SimulationClient";
import Planning from "@/app/admin/planning/Planning";
import { example } from "./planning-fixture";
const planning = new URLSearchParams(location.search).has("planning");
createRoot(document.getElementById("root")!).render(planning ? <Planning data={example()} /> : <SimulationClient/>);
