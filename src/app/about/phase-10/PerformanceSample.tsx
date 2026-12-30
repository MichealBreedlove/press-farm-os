"use client";

import {useState} from "react";
import Performance from "@/app/admin/reports/performance/Performance";
import {performanceReport,type Data} from "@/lib/reports/performance";

const cut={planting_id:"basil",harvested_on:"2027-01-13",quantity:12,unit:"BU",source:"manual",notes:null,
 field_estimate:false,plantings:{item_id:"herb",crop_name:"Basil",variety:"Genovese",harvest_size:null,bed_feet:10}};
const loss={id:"one",item_id:"herb",unit:"BU",quantity:2,produce_balances:{item_name:"Basil"},created_at:"2027-01-13T13:00:00Z"};
const job={type:"sow",due_date:"2027-01-12",status:"open",completed_at:null};
const data:Data={cuts:[cut,{...cut,quantity:8,harvested_on:"2027-01-14"},{...cut,quantity:10,harvested_on:"2027-01-04"},
 {...cut,field_estimate:true,source:"pick"},{...cut,unit:"LB",quantity:4,planting_id:"leaf",
  plantings:{...cut.plantings,item_id:"lettuce",crop_name:"Lettuce",variety:"Little Gem",bed_feet:8}}],
 waste:[loss,{...loss,id:"two",quantity:3,created_at:"2027-01-02T14:00:00Z"}],
 tasks:[job,{...job,status:"completed",completed_at:"2027-01-12T21:00:00Z"}],
 shifts:[{hours:8,date:"2027-01-11"},{hours:5,date:"2027-01-13"},{hours:6,date:"2027-01-02"}]};
export default function PerformanceSample(){
 const [days,set]=useState<"7"|"28">("7");
 return <Performance report={performanceReport("2027-01-15",days,data)} sample={set}/>;
}
