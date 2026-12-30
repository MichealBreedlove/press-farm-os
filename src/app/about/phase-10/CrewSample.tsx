"use client";

import { useState } from "react";
import { CrewToday } from "@/components/shared/CrewToday";
import { CrewFinish } from "@/app/farm-tasks/CrewFinish";
import type { BoardTask } from "@/lib/tasks/board";
import { localizeTaskDescription, localizeTaskTitle } from "@/lib/tasks/localize";
import { formatLocation } from "@/lib/tasks/location";

const today="2027-03-11";
const base:BoardTask={
  id:"practice-hose",title:"Check the drip line",title_es:"Revisar la línea de riego",
  description:"Walk the line and note any leaks by row.",description_es:"Recorra la línea y anote las fugas por hilera.",
  type:"maintenance",due_date:today,due_time:"08:30",priority:1,photo_urls:[],completed_at:null,
  completed_by_name:null,assignee_ids:["practice"],assignee_names:["Alex"],location_place:"farm",
  location_quadrant:1,location_rows:"2–4",stage_index:null,stage_count:null,is_microgreen:false,subject:null,
};
const tasks:BoardTask[]=[base,{
  ...base,id:"practice-basil",title:"Check basil seedlings",title_es:"Revisar las plántulas de albahaca",
  description:"Check moisture and note any dry trays.",description_es:"Revise la humedad y anote las bandejas secas.",
  assignee_ids:[],assignee_names:[],location_place:"greenhouse",location_quadrant:null,location_rows:"A",
  priority:2,due_time:"10:00",
},{
  ...base,id:"practice-tools",title:"Count hand tools",title_es:"Contar herramientas de mano",
  description:"Count trowels and list any missing tools.",description_es:"Cuente las palas y anote las que falten.",
  priority:2,due_time:null,due_date:"2027-03-12",location_quadrant:null,location_rows:"Shed",
}];

export default function CrewSample() {
  const [lang,setLang]=useState<"en"|"es">("en");
  const [completed,setCompleted]=useState<string[]>([]);
  const [opened,setOpened]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const say=(en:string,es:string)=>lang==="es"?es:en;
  const pending=tasks.filter(task=>!completed.includes(task.id));
  return <section aria-label="Crew practice" lang={lang} className="space-y-3 text-farm-dark [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xl font-semibold">{say("Crew practice","Práctica del equipo")}</h3>
      <button type="button" className="min-h-11 rounded-xl border border-farm-dark/20 bg-white px-4 font-semibold"
        onClick={()=>setLang(lang==="en"?"es":"en")}>{say("Español","English")}</button>
    </div>
    <p className="text-sm">{say("Try a sample assignment. Open a task, keep a draft and resume it before finishing.",
      "Abra una tarea de ejemplo. Guarde un borrador y retómelo antes de terminar.")}</p>
    <CrewToday key={revision} rows={pending} today={today} me="practice" lang={lang} browse sample onSampleOpenAction={setOpened}/>
    {pending.map(task=><article key={task.id+revision} id={"crew-task-"+task.id} hidden={opened!==task.id}
      tabIndex={-1} className="card scroll-mt-24 space-y-2 p-4">
      <h4 className="text-lg font-bold">{localizeTaskTitle(task,lang)}</h4>
      <p className="text-sm font-semibold text-farm-green-dark">{formatLocation(task,lang)} · {task.due_date}</p>
      <p>{localizeTaskDescription(task,lang)}</p>
      <CrewFinish actor="practice" taskId={task.id} title={localizeTaskTitle(task,lang)} lang={lang}
        startsOn={task.due_date} today={today} sample onFinish={async()=>{
          setCompleted(ids=>[...ids,task.id]);setOpened(null);return true;
        }}/>
    </article>)}
    {completed.length>0 && !opened && <p role="status" className="rounded-xl bg-farm-green-light p-3 font-semibold text-farm-green-dark">
      {say("Practice complete. Nothing was sent.","Práctica terminada. No se envió nada.")}
    </p>}
    <button type="button" className="min-h-11 px-2 font-semibold text-farm-green-dark underline" onClick={()=>{
      setOpened(null);setCompleted([]);setRevision(n=>n+1);
    }}>{say("Reset practice","Reiniciar práctica")}</button>
  </section>;
}
