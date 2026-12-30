import {useState} from "react";
import type {Assumptions} from "@/lib/farm-plan/capacity";
import {availability,balanceCrew,reviewAssignment,applyChoice,shiftCsv,
  type Choice,type CrewWork,type Limits} from "@/lib/farm-plan/staffing";
import {fmt} from "@/lib/farm-plan/answers";
import {card,button,control} from "./style";

const weekdays=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
export default function DayPlanner({today,work,model,setWork,simulate}:{
  today:string;work:CrewWork;model:Assumptions;setWork:(work:CrewWork)=>void;simulate:boolean;
}){
  const [limits,setLimits]=useState(()=>availability(work));
  const [review,setReview]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [limit,setLimit]=useState(10);
  const plan=balanceCrew(today,work,model,limits);
  const choices=plan?.pending.filter(c=>c.person)??[];
  const blocked=plan?.pending.filter(c=>!c.person)??[];
  const token=(choice:Choice)=>JSON.stringify([reviewAssignment(choice),limits,model]);
  function update(id:string,value:Limits){
    setLimits({...limits,[id]:value});
    setReview("");
  }
  async function accept(choice:Choice){
    if(!choice.person || review!==token(choice) || busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (!simulate) {
        const res=await fetch("/api/admin/operations/balance",{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({today,model,limits,confirmed:true,review:reviewAssignment(choice)})});
        const saved=await res.json();
        if (!res.ok || saved?.id!==choice.slot.id || saved?.person!==choice.person.id) {
          setMessage(saved?.error||"Check Tasks and refresh before assigning again.");
          return;
        }
      }
      setWork(applyChoice(work,choice,today));
      setMessage((simulate?"Simulated assignment · ":"Assigned · ")+choice.slot.title+" → "+choice.person.name+
        (simulate?". No records changed.":". The original deadline stays in place."));
    } catch {
      setMessage("Could not verify the assignment. Check Tasks and refresh before trying again.");
    } finally { setBusy(false);setReview(""); }
  }
  function download(){
    if (!plan) return;
    const url=URL.createObjectURL(new Blob(["\uFEFF",shiftCsv(plan)],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");
    link.download="crew-plan-"+today+".csv";link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section aria-label="Daily crew schedule" className={card}>
    <h2 className="font-display text-xl">Daily crew schedule</h2>
    <p>Open manual tasks go to the least loaded available person by deadline. Existing assignments, linked work and fixed times stay in Tasks. Confirm shift times and skills before assigning.</p>
    <details><summary className="min-h-11 cursor-pointer py-3 font-semibold">Set daily hours and days off</summary>
      <p>All days start available. Set limits for this session and adjust weekly hours above.</p>
      {work.people.map(p=>{
        const value=limits[p.id];
        return <fieldset key={p.id} disabled={busy} className="mt-3 min-w-0 border-t border-stone-200 pt-3">
          <label className="block font-medium">{p.name} · hours/day
            <input value={Number.isFinite(value.daily)?value.daily:""} className={control+" sm:max-w-xs"} type="number"
              min={0} max={24} step="any" onChange={e=>update(p.id,{...value,daily:e.target.valueAsNumber})}/></label>
          <div role="group" aria-label={p.name+" days off"} className="mt-2 flex flex-wrap items-center gap-1">
            <span>Days off</span>
            {weekdays.map((day,i)=><button key={day} type="button" aria-pressed={value.off.includes(i)}
              className={"min-h-11 min-w-11 rounded-xl font-semibold "+(value.off.includes(i)?"bg-farm-green-dark text-white":"bg-stone-100")}
              onClick={()=>update(p.id,{...value,off:value.off.includes(i)?value.off.filter(n=>n!==i):[...value.off,i]})}>{day}</button>)}
          </div>
        </fieldset>;
      })}
    </details>
    {!plan ? <p role="alert">Check weekly limits, minutes and daily hours from 0 to 24.</p>:<>
      <p className="rounded-xl bg-farm-cream p-3 font-semibold text-farm-green-dark">
        {choices.length} to assign · {blocked.length} without capacity · {plan.pressure.length} daily limits exceeded
      </p>
      <p>Late work counts today. Flexible jobs stay within their deadline week. Approval saves only the assignee. Download the schedule for suggested work days.</p>
      {simulate&&<p className="font-semibold text-amber-900">Practice only. No tasks will be changed.</p>}
      {message&&<p role="status" className="rounded-xl bg-stone-100 p-3 font-semibold">{message}</p>}
      {!!plan.pressure.length&&<details><summary className="min-h-11 cursor-pointer py-3 font-semibold text-amber-900">Check overloaded days</summary>
        {plan.pressure.map(s=><p key={s.person.id+s.day}>{s.day} · {s.person.name} · {fmt(s.minutes/60)} h assigned with {fmt(s.cap/60)} h available</p>)}
      </details>}
      {!!blocked.length&&<details><summary className="min-h-11 cursor-pointer py-3 font-semibold text-amber-900">Needs coverage</summary>
        {blocked.slice(0,limit).map(c=><p key={c.slot.id}>{c.slot.title} · Due {c.slot.due} · {c.minutes} min</p>)}
        {blocked.length>limit&&<button className={button} onClick={()=>setLimit(limit+20)}>Show more uncovered tasks</button>}
      </details>}
      {choices.slice(0,limit).map(c=><article key={c.slot.id} className="space-y-2 border-t border-stone-200 pt-3">
        <h3 className="font-semibold">{c.slot.title}</h3>
        <p><strong>{c.person!.name}</strong> · {c.day} · {c.minutes} min</p>
        <p className={c.slot.due<today?"text-amber-900":"text-stone-600"}>{c.slot.due<today?"Overdue since":"Due"} {c.slot.due}</p>
        {review===token(c)?<>
          <p>Assign this task to {c.person!.name} and keep the deadline of {c.slot.due}?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={button} onClick={()=>accept(c)}>
              {busy?"Saving…":simulate?"Simulate assignment":"Confirm assignment"}</button>
            <button type="button" disabled={busy} className="min-h-11 px-3 underline" onClick={()=>setReview("")}>Cancel</button>
          </div>
        </>:<button type="button" className={button} disabled={busy} onClick={()=>{setReview(token(c));setMessage("");}}>Review assignment</button>}
      </article>)}
      {choices.length>limit && <button className={button} onClick={()=>setLimit(limit+10)}>Show more assignments</button>}
      {!plan.pending.length&&<p>No unassigned manual jobs eligible for scheduling.</p>}
      {!!work.slots?.length&&<button type="button" className="block min-h-11 font-semibold text-farm-green-dark underline" onClick={download}>Crew schedule CSV</button>}
    </>}
  </section>;
}
