import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { effectiveAssigneeIds, isMicrogreenTask } from "@/lib/tasks/assign";
import { currentStagesOnly, type StagedRow } from "@/lib/tasks/stages";

export type Person={id:string;name:string;owner:boolean};
export type Job=StagedRow & {
  due_date:string; type:string; source:string; assigned_to:string|null; assignee_ids:string[]|null;
  microgreen_batch_id:string|null; microgreen_crop_id:string|null;
};
export type Work = {people:Person[]; loads:{week:number; kind:string; ids:string[]; count:number; late:number}[]; deferred:number};
export const groups=["Sowing","Transplanting","Harvest","Maintenance","Other"] as const;
export const standardMinutes:Record<string,number>={Sowing:30,Transplanting:60,Harvest:45,Maintenance:30,Other:30};
const kindFor=(type:string)=>({sow:"Sowing",transplant:"Transplanting",harvest:"Harvest",maintenance:"Maintenance"} as Record<string,string>)[type] ?? "Other";
export function buildWork(today:string,people:Person[],tasks:Job[]):Work {
  const first=new Map<string,number>();
  for (const t of tasks) {
    if(t.stage_group_id && t.stage_index!=null && ["open","snoozed"].includes(t.status)) {
      first.set(t.stage_group_id,Math.min(first.get(t.stage_group_id)??Infinity,t.stage_index));
    }
  }
  const last=addDays(today,27);
  const active=tasks.filter(t=>t.status==="open" && t.due_date<=last);
  const current=currentStagesOnly(active,first);
  const owner=people.find(p=>p.owner)?.id??null;
  const grouped=new Map<string,Work["loads"][number]>();
  for(const t of current){
    const week=Math.max(0,Math.floor(daysBetween(today,t.due_date)/7));
    const ids=isMicrogreenTask(t) ? owner ? [owner] : ["missing-owner"] : effectiveAssigneeIds(t,owner).sort();
    const kind=kindFor(t.type);
    const key=JSON.stringify([week,kind,ids]);
    const row=grouped.get(key)??{week,ids,kind,count:0,late:0};
    row.count++;
    if (t.due_date<today) row.late++;
    grouped.set(key,row);
  }
  return {people,loads:Array.from(grouped.values()),deferred:active.length-current.length};
}
export type Assumptions={minutes:Record<string,number>; hours:Record<string,number>; standardWeek:number};
export const defaults=(work:Work|null):Assumptions=>({
  minutes:{...standardMinutes},hours:Object.fromEntries((work?.people??[]).map(p=>[p.id,40])),standardWeek:40,
});
export function workload(today:string,work:Work,model:Assumptions) {
  const {minutes,hours,standardWeek}=model;
  if(!Number.isFinite(standardWeek)||standardWeek<=0||standardWeek>168 ||
    groups.some(g=>!Number.isFinite(minutes[g])||minutes[g]<=0||minutes[g]>1440) ||
    work.people.some(p=>!Number.isFinite(hours[p.id])||hours[p.id]<0||hours[p.id]>168)) return null;
  return Array.from({length:4},(_,week)=>{
    const people=work.people.map(p=>({...p,need:0,available:hours[p.id]}));
    const byId=new Map(people.map(p=>[p.id,p]));
    let need=0,unassigned=0,overdue=0,tasks=0,missing=0;
    for (const row of work.loads.filter(l=>l.week===week)){
      const min=minutes[row.kind]*row.count;
      tasks+=row.count;
      overdue+=row.late;
      if (!row.ids.length) {unassigned+=min;need+=min;}
      for(const id of row.ids){
        need+=min;
        const p=byId.get(id);
        if(p) p.need+=min/60;
        else missing+=min;
      }
    }
    const available=people.reduce((s,p)=>s+p.available,0);
    const short=Math.max(0,need/60-available);
    return {start:addDays(today,week*7),end:addDays(today,week*7+6),people,available,need:need/60,
      short,extra:Math.ceil(short/standardWeek-1e-9)||0,unassigned:unassigned/60,missing:missing/60,tasks,overdue};
  });
}

export type Scenario={current:number; acres:number; usable:number; pitch:number; length:number;
  rate:number|null; hoursPer100:number; workWeek:number; cycles:number};
export const example:Scenario={current:0.5,acres:5,usable:60,pitch:4,length:25,rate:null,hoursPer100:2,workWeek:40,cycles:1};
export function expansion(s:Scenario) {
  if ([s.current,s.acres,s.usable,s.pitch,s.length,s.hoursPer100,s.workWeek,s.cycles]
    .some(v=>!Number.isFinite(v)||v<=0)||s.current>1000||s.acres>1000||s.usable>100||
    s.pitch<0.5||s.pitch>100||s.length<1||s.length>5000||s.hoursPer100>168||
    s.workWeek>168||!Number.isInteger(s.cycles)||s.cycles>52||
    (s.rate!=null && (!Number.isFinite(s.rate)||s.rate<=0||s.rate>10000))) return null;
  function site(acres:number) {
    const rows=Math.floor(acres*43560*s.usable/100/s.pitch/s.length);
    const feet=rows*s.length;
    const hours=feet/100*s.hoursPer100;
    return {acres,rows,feet,hours,people:Math.ceil(hours/s.workWeek),output:s.rate==null?null:feet*s.rate*s.cycles};
  }
  return {before:site(s.current),after:site(s.acres)};
}
