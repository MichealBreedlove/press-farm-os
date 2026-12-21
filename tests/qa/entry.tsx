import React from "react";
import {createRoot} from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import {SimulationClient} from "@/app/admin/training-simulation/SimulationClient";
createRoot(document.getElementById("root")!).render(<SimulationClient/>);
