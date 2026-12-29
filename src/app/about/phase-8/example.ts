import {samplePlan} from "../phase-7/examples";
import {outlook} from "@/lib/farm-plan/outlook";
import {predictions} from "@/lib/planning/plan";
import type {Dashboard} from "@/lib/farm-plan/answers";
import type {RequestLine} from "@/lib/planning/demand";

export function practicePlan(){
  const data=samplePlan(),item=data.items[0];
  const requests:RequestLine[]=["2027-01-13","2027-01-20","2027-01-27"].flatMap(day=>
    ["press","understudy"].map(kitchen=>({kitchen,itemId:item.id,unit:"bu",qty:kitchen==="press"?10:8,
      variant:"",day,short:0,event:false})));
  const line={...requests[0],day:"2026-12-22",qty:4};
  Object.assign(data,predictions([line,...requests],data.today));
  data.openBookings=[line];
  data.windows=[data.windows[0],...["2027-01-13","2027-01-20","2027-01-27"].map(day=>({...data.windows[1],start:day,end:day}))];
  return data;
}

export function practiceDashboard():Dashboard{
  const data=practicePlan();
  return {today:data.today,confirmed:outlook(data),estimated:outlook(data,true),low:["Potting mix · 2 bags remaining","Mustard · seed count low"],
    recommendations:["Potting mix · Order 6 bags","Mustard · Order 120 seeds"],ai:false,seedIssue:false,work:{people:[{id:"1",name:"Avery",owner:true},{id:"2",name:"Sam",owner:false}],
    loads:[{kind:"Sowing",count:8,late:1,ids:["1"],week:0},{kind:"Harvest",count:12,late:0,ids:["1","2"],week:0},
      {kind:"Maintenance",count:10,late:0,ids:[],week:1},{kind:"Transplanting",count:4,late:0,ids:["2"],week:2}],deferred:1}};
}
