"use client";

import {useMemo,useState} from "react";
import FarmPlan from "@/app/admin/farm-plan/FarmPlan";
import Planning from "@/app/admin/planning/Planning";
import {practiceDashboard,practicePlan} from "../phase-8/example";
import {outlook,type Rotation} from "@/lib/farm-plan/outlook";
import {staffWork,type StaffJob} from "@/lib/farm-plan/staffing";

export default function PlanningSample(){
  const {data,dashboard}=useMemo(()=>{
    const data=practicePlan();
    data.succession!.rows=[{label:"Q1 · Row 14",feet:25,holds:[{from:data.today,through:"2027-02-28",feet:13}]}];
    const dashboard=practiceDashboard();
    dashboard.confirmed=outlook(data);
    dashboard.estimated=outlook(data,true);
    const task:StaffJob={id:"mix",title:"Prepare propagation mix",type:"maintenance",source:"manual",status:"open",
      microgreen_crop_id:null,microgreen_batch_id:null,stage_group_id:null,stage_index:null,planting_id:null,
      assigned_to:null,assignee_ids:[],due_date:data.today,starts_on:data.today,due_time:null,updated_at:"sample"};
    const team=dashboard.work!.people;
    dashboard.work=staffWork(data.today,team,[task,{...task,id:"existing",title:"Check greenhouse",assigned_to:team[0].id,assignee_ids:[team[0].id]}]);
    return {data,dashboard};
  },[]);
  const [run,setRun]=useState<Rotation|null>(null);
  if(!run) return <FarmPlan data={dashboard} practice rehearse={setRun}/>;
  return <>
    <button className="mx-4 min-h-11 font-semibold text-farm-green-dark underline" onClick={()=>setRun(null)}>Back to outlook</button>
    <Planning sample="planting" data={{...data,demo:true}} initialRun={{...run,estimates:run.fromForecast}}/>
  </>;
}
