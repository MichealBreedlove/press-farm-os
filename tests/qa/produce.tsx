import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import Produce from "@/app/admin/produce/Produce";
import type { ProduceData } from "@/lib/produce";

const id = "00000000-0000-4000-8000-000000000001";
const data: ProduceData = {
  today:"2026-12-23",since:"2026-12-17",
  crops:[
    { id,name:"Lemon basil",unit_type:"bu, lbs",yield_unit:"lbs",is_archived:false },
    { id:"00000000-0000-4000-8000-000000000002",name:"Long red radish",unit_type:"",yield_unit:null,is_archived:false },
  ],
  balances:[],movements:[],
  harvested:[{ item_id:id,unit:"lbs",quantity:14 }],
  delivered:[{ item_id:id,unit:"lbs",quantity:8 }],
};

createRoot(document.getElementById("root")!).render(
  <Produce initial={data} preview={!location.search.includes("retry")} />
);
