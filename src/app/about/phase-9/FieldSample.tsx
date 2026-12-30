"use client";

import { useState } from "react";
import GroundJournal from "@/app/admin/field-guide/GroundJournal";
import Expansion from "@/app/admin/farm-plan/Expansion";
import { card } from "@/app/admin/farm-plan/style";
import { example,expansion } from "@/lib/farm-plan/capacity";
import { sampleFieldGuide } from "@/lib/operations/field-guide";
import type { GroundData } from "@/lib/operations/field-journal";

const field=sampleFieldGuide();
const prior={...field.plantings[0],status:"terminated",location_quadrant:1,location_rows:"1",
  harvest_start:null,harvest_end:null};
const journal:GroundData={
  families:{pepper:"nightshade",lettuce:"aster"},
  past:[
    {...prior,id:"peppers",crop_name:"Sweet peppers",item_id:"pepper",sow_date:"2026-04-10",
      transplant_date:"2026-05-19",termination_date:"2026-10-01"},
    {...prior,id:"salad",crop_name:"Lettuce",item_id:"lettuce",sow_date:"2026-10-12",termination_date:"2026-12-12"},
  ],
  entries:[{id:"00000000-0000-4000-8000-000000000001",row:"1-regular-1",day:"2026-12-14",ph:6.4,organic:3.5,notes:"Sample lab result"}],
};

export default function FieldSample() {
  const [value,setValue]=useState(example);
  const [unit,setUnit]=useState("lb");
  return <div className="min-w-0 space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <section className={card}>
      <h2 className="font-display text-xl">Rotation and soil</h2>
      <p>Try Nightshades on Q1 Row 1. Enter a new soil observation to compare with the sample lab result. Practice data resets on reload.</p>
      <GroundJournal data={field} journal={journal} practice/>
    </section>
    <Expansion value={value} setValue={setValue} crop="" setCrop={()=>{}} rates={[]} unit={unit} setUnit={setUnit} result={expansion(value)}/>
  </div>;
}
