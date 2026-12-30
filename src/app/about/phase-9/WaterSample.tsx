"use client";
import WaterPlan from "@/app/admin/operations/irrigation/WaterPlan";

export default function WaterSample(){
  return <WaterPlan practice today="2026-12-30" initial={[
    {name:"Basil · Row 14",site:"farm",rate:0.5,efficiency:80,coefficient:0.8},
    {name:"Restaurant beds",site:"press",rate:0.5,efficiency:80,coefficient:0.8},
    {name:"Propagation",site:"greenhouse",rate:null,efficiency:null,coefficient:null},
  ]} weather={[
    {town:"Yountville",days:[
      {day:"2026-12-30",low:44,high:74,gust:5,rain:0,referenceInches:0.2},
      {day:"2026-12-31",low:45,high:68,gust:10,rain:0.3,referenceInches:0.1},
      {day:"2027-01-01",low:40,high:63,gust:18,rain:0,referenceInches:0.12},
    ]},
    {town:"St. Helena",days:[
      {day:"2026-12-30",low:44,high:65,gust:12,rain:0.4,referenceInches:0.09},
      {day:"2026-12-31",low:41,high:53,gust:22,rain:0.5,referenceInches:0.07},
    ]},
  ]}/>;
}
