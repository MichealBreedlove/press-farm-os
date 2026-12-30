"use client";

import { useState } from "react";
import RowMap from "@/app/admin/field-guide/RowMap";
import Expansion from "@/app/admin/farm-plan/Expansion";
import { example,expansion } from "@/lib/farm-plan/capacity";
import { sampleFieldGuide,type FieldGuideData } from "@/lib/operations/field-guide";

const base=sampleFieldGuide();
const field:FieldGuideData={
  today:base.today,
  setting:{value:JSON.stringify({quadrants:{1:{rows:3,rowFeet:20},2:{rows:4,rowFeet:25}}})},
  plantings:[
    {...base.plantings[0],location_quadrant:1,harvest_start:"2027-01-18"},
    {...base.plantings[1],location_quadrant:1,harvest_start:"2027-01-10",harvest_end:"2027-01-20"},
    {...base.plantings[2],location_quadrant:1},
    {...base.plantings[0],id:"little-gem",crop_name:"Little Gem lettuce",location_quadrant:2,bed_feet:20,location_rows:"1–2"},
    {...base.plantings[0],id:"radish",crop_name:"Radishes",location_quadrant:2,location_rows:"3",termination_date:null},
  ],
};
const rates=[{name:"Basil",unit:"bunches",rate:2,source:"Sample yield"}];

export default function MapSample() {
  const [value,setValue]=useState(example);
  const [crop,setCrop]=useState("0");
  const [unit,setUnit]=useState("lb");
  const rate=crop===""?value.rate:rates[0].rate;
  return <div className="min-w-0 space-y-5 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <p>Sample field · Select Q1 row 1 and go to harvest, or jump forward a week to see the basil booking. Pin a trial in the season budget and adjust its staffing or water assumptions. Reload to reset.</p>
    <RowMap data={field}/>
    <Expansion value={value} setValue={setValue} unit={unit} setUnit={setUnit} rates={rates} crop={crop} setCrop={setCrop} result={expansion({...value,rate})}/>
  </div>;
}
