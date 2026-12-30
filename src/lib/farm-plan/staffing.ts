import {addDays,daysBetween} from "@/lib/forecasting/dates";
import {effectiveAssigneeIds,isMicrogreenTask} from "@/lib/tasks/assign";
import {currentStagesOnly} from "@/lib/tasks/stages";
import {csvCell} from "@/lib/planting-calendar/view";
import {buildWork,workload,type Assumptions,type Job,type Person,type Work} from "./capacity";

export type StaffJob=Job & {
  id:string;title:string;updated_at:string;starts_on:string;due_time:string|null;planting_id:string|null;
};
type Shift={id:string;title:string;kind:string;start:string;due:string;ids:string[];revision:string|null};
export type CrewWork=Work & {slots?:Shift[]};
export type Limits={daily:number;off:number[]};
export type Availability=Record<string,Limits>;
export type Choice={slot:Shift;person:Person|null;day:string;minutes:number};
export const availability=(work:Work)=>Object.fromEntries(work.people.map(p=>[p.id,{daily:8,off:[] as number[]}]));

// Project only the fields needed on the authenticated manager page. Other
// tasks reserve time but never acquire a revision eligible for reassignment.
export function staffWork(today:string,people:Person[],tasks:StaffJob[]):CrewWork {
  const first=new Map<string,number>();
  for(const t of tasks) if (t.stage_group_id && t.stage_index!=null && ["open","snoozed"].includes(t.status))
    first.set(t.stage_group_id,Math.min(first.get(t.stage_group_id)??Infinity,t.stage_index));
  const end=addDays(today,27);
  const current=currentStagesOnly(tasks.filter(t=>t.status==="open" && t.due_date<=end),first);
  const owner=people.find(p=>p.owner)?.id??null;
  const slots=current.map(t=>{
    const micro=isMicrogreenTask(t);
    const ids=micro ? [owner??"missing-owner"] : effectiveAssigneeIds(t,owner);
    const offer=!micro && t.source==="manual" && !t.assigned_to && t.assignee_ids?.length===0 &&
      !t.stage_group_id && !t.planting_id && !t.due_time && !!t.updated_at;
    const kind=({sow:"Sowing",transplant:"Transplanting",harvest:"Harvest",maintenance:"Maintenance"} as Record<string,string>)[t.type]??"Other";
    return {id:t.id,title:t.title,kind,start:t.due_time?t.due_date:t.starts_on||t.due_date,due:t.due_date,ids,
      revision:offer?t.updated_at:null};
  });
  return {...buildWork(today,people,tasks),slots};
}

export function balanceCrew(today:string,work:CrewWork,model:Assumptions,limits:Availability) {
  if (!work.slots || !model?.minutes || !model.hours || !limits || !workload(today,work,model)) return null;
  const days=Array.from({length:28},(_,i)=>addDays(today,i));
  const weekdays=days.map(d=>new Date(d+"T12:00:00Z").getUTCDay());
  const team=work.people.map(person=>({person,limits:limits[person.id],week:model.hours[person.id]*60,
    weekly:[0,0,0,0],daily:days.map(()=>0)}));
  if(team.some(p=>!p.limits || !Number.isFinite(p.limits.daily) || p.limits.daily<0 || p.limits.daily>24 ||
    !Array.isArray(p.limits.off) || p.limits.off.length>7 ||
    p.limits.off.some(d=>!Number.isInteger(d)||d<0||d>6))) return null;
  const people=new Map(team.map(p=>[p.person.id,p]));
  const pending:Choice[]=[],locked:Choice[]=[];
  const byDue=(a:Shift,b:Shift)=>a.due.localeCompare(b.due)||b.start.localeCompare(a.start)||a.id.localeCompare(b.id);
  // Apply fixed jobs before flexible work. Reserve each person's full
  // duration. Shared jobs stay together, and late tasks count today.
  const fixed=work.slots.filter(t=>!t.revision).sort((a,b)=>
    Number(a.start!==a.due)-Number(b.start!==b.due) || byDue(a,b));
  for(const slot of fixed) {
    const last=Math.max(0,daysBetween(today,slot.due)), w=Math.floor(last/7);
    const minutes=model.minutes[slot.kind];
    let i=last;
    if (slot.ids.length===1 && slot.start<slot.due) {
      const only=people.get(slot.ids[0]);
      if (only) for(let n=Math.max(w*7,daysBetween(today,slot.start));n<last;n++) {
        if (!only.limits.off.includes(weekdays[n]) && only.daily[n]+minutes<=only.limits.daily*60) {
          i=n; break;
        }
      }
    }
    if (!slot.ids.length) locked.push({slot,minutes,day:days[i],person:null});
    for(const id of slot.ids) {
      const p=people.get(id);
      if (p) { p.daily[i]+=minutes; p.weekly[w]+=minutes; }
      locked.push({slot,minutes,day:days[i],person:p?.person??null});
    }
  }
  // Earliest deadline first, then the least loaded eligible person.
  // Flexible work remains in its deadline week so the four-week totals
  // and the day suggestions use the same weekly capacity.
  for (const slot of work.slots.filter(t=>t.revision).sort(byDue)) {
    const last=Math.max(0,daysBetween(today,slot.due)),w=Math.floor(last/7);
    const first=Math.max(w*7,daysBetween(today,slot.start));
    const minutes=model.minutes[slot.kind];
    let best:{p:typeof team[number];index:number;score:number}|undefined;
    for(const p of team){
      if (p.weekly[w]+minutes>p.week || !p.week) continue;
      for(let i=first;i<=last;i++){
        if (p.limits.off.includes(weekdays[i]) || p.daily[i]+minutes>p.limits.daily*60) continue;
        const score=(p.weekly[w]+minutes)/p.week;
        if (!best || score<best.score || (score===best.score && i<best.index)) best={p,index:i,score};
        break;
      }
    }
    if (best) {
      best.p.daily[best.index]+=minutes;
      best.p.weekly[w]+=minutes;
    }
    pending.push({slot,minutes,person:best?.p.person??null,day:days[best?.index??last]});
  }
  const pressure=team.flatMap(p=>p.daily.flatMap((minutes,i)=>{
    const cap=p.limits.off.includes(weekdays[i])?0:p.limits.daily*60;
    return minutes>cap ? [{person:p.person,day:days[i],minutes,cap}] : [];
  })).sort((a,b)=>a.day.localeCompare(b.day));
  return {pending,locked,pressure};
}

export function reviewAssignment(c:Choice) {
  return JSON.stringify([c.slot.id,c.slot.revision,c.slot.title,c.slot.due,c.person?.id,c.person?.name,c.day,c.minutes]);
}

export function applyChoice(work:CrewWork,choice:Choice,today:string):CrewWork {
  if (!choice.person || !work.slots?.some(t=>t.id===choice.slot.id&&!!t.revision)) return work;
  const {slot,person}=choice;
  const week=Math.max(0,Math.floor(daysBetween(today,slot.due)/7));
  const late=Number(slot.due<today);
  const loads=work.loads.map(l=>!l.ids.length && l.week===week && l.kind===slot.kind?
    {...l,count:l.count-1,late:l.late-late}:l).filter(l=>l.count);
  loads.push({week,kind:slot.kind,count:1,late,ids:[person.id]});
  return {...work,loads,slots:work.slots.map(t=>t.id===slot.id ? {...t,ids:[person.id],revision:null}:t)};
}

export function shiftCsv(plan:NonNullable<ReturnType<typeof balanceCrew>>) {
  const rows=[["Planned day","Deadline","Task","Person","Minutes","Assignment"]];
  const choices=[...plan.locked,...plan.pending].sort((a,b)=>a.day.localeCompare(b.day));
  for (const c of choices) rows.push([c.slot.revision && !c.person?"":c.day,c.slot.due,c.slot.title,
    c.person?.name??"Check assignment",String(c.minutes),c.slot.revision ? c.person?"Suggested":"No capacity" :
    c.person?"Assigned":"Review in Tasks"]);
  return rows.map(r=>r.map(v=>csvCell(v.trimStart())).join(",")).join("\r\n");
}
