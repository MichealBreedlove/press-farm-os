import {addDays} from "@/lib/forecasting/dates";
import type {Outlook} from "./outlook";
import type {CrewWork} from "./staffing";
import type {workload,expansion} from "./capacity";
import type {Query} from "./questions";

export type Dashboard={today:string;work:CrewWork|null;confirmed:Outlook|null;estimated:Outlook|null;
  low:string[]|null;seedIssue:boolean;ai:boolean;recommendations?:string[];incompleteSeeds?:boolean};
export const fmt=(v:number)=>v.toLocaleString("en-US",{maximumFractionDigits:2});
export function answer(q:Query,data:Dashboard,plan:Outlook|null,crew:ReturnType<typeof workload>,
  scale:ReturnType<typeof expansion>,unit:string,assumption:string) {
  const matches=(text:string)=>text.toLowerCase().includes(q.crop.toLowerCase());
  const when=(day:string)=>q.horizon==="today" ? day===data.today : q.horizon==="tomorrow" ?
    day===addDays(data.today,1) : q.horizon==="week" ? day>=data.today && day<=addDays(data.today,6) : true;
  const unavailable=["The records for this question are unavailable. Refresh before planning."];
  const lines:string[]=[];
  switch(q.topic){
    case "staff":
      if (!crew) return ["Check the task list and staffing assumptions before estimating hours."];
      return ["Open tasks by deadline for four weeks, including overdue work in week one. Change the time estimates in Crew.",
        ...crew.map(w=>w.start+" · "+w.tasks+" tasks · "+fmt(w.need)+" hours needed, "+fmt(w.available)+" available. "+
          (w.short>0 ? w.extra+" extra staff at the selected hours per person." : "No overall shortfall.")+
          (w.people.some(p=>p.need>p.available)||w.missing ? " Review assignments." : ""))];
    case "expansion":
      if(!scale) return ["Review the area, spacing and labor inputs in Expansion."];
      return ["Expansion scenario · "+fmt(scale.after.acres)+" acres · "+fmt(scale.after.feet)+" row ft · "+
        fmt(scale.after.hours)+" crew hours per week.",
        scale.after.output==null ? "Choose a crop yield in Expansion to estimate output." :
          fmt(scale.after.output)+" "+unit+" over the modeled cycles for "+assumption+". This assumes a single crop across the usable area."];
    case "restock":
      if (!data.low) return unavailable;
      lines.push(...(data.recommendations??[]).filter(matches),...data.low.filter(matches));
      if (!lines.length) lines.push("No matching low stock flags in tracked counts. Check uncounted stock separately.");
      if (data.seedIssue || data.incompleteSeeds) lines.push("Seed needs are unavailable. Check counts and upcoming sowings.");
      return lines;
    default: break;
  }
  if(!plan) return unavailable;
  if(q.topic==="harvest"){
    if(!plan.picks) return unavailable;
    const picks=plan.picks.filter(p=>when(p.day)&&matches(p.name)).sort((a,b)=>a.day.localeCompare(b.day));
    lines.push(...picks.map(p=>[p.day,p.kitchen,p.name,p.variant,fmt(p.quantity)+" "+p.unit.toUpperCase()].filter(Boolean).join(" · ")));
    if(!lines.length) lines.push("No matching unpicked order lines found. Check substitutions and extras on the harvest sheet.");
    lines.push("Open picks only, next seven days. Verify substitutions and packing separately.");
  }
  if(q.topic==="sowing"){
    for(const r of plan.rotations.map(p=>p.alternative??p).filter(r=>matches(r.name)&&when(r.sow))) lines.push(
      r.sow+" · "+r.name+" · "+fmt(r.target)+" "+r.unit.toUpperCase()+" per week for "+r.weeks+" weeks. "+r.room+
      (r.fromForecast ? ". Includes estimates." : ". Confirmed demand."));
    if(!lines.length) lines.push("No matching repeat sowings with verified timing. Check one-time orders, yield rates and missing harvest windows.");
    lines.push("Check Succession and review the calendar before planting.");
  }
  if(q.topic==="yield"){
    lines.push(...plan.below.filter(matches));
    if(!lines.length) lines.push("No matching measured yields below a comparable catalog rate. Check missing rates and unfinished plantings in Yield & stock.");
  }
  if(q.topic==="shortages"){
    const daySpecific=q.horizon==="today"||q.horizon==="tomorrow";
    if(daySpecific) lines.push("The forecast measures weekly gaps. Check the harvest sheet for individual delivery dates.");
    const rows=plan.gaps.filter(g=>matches(g.name)&&(daySpecific?g.week===0:when(g.by)));
    lines.push(...rows.map(g=>g.by+" · "+g.name+" · "+(g.amount==null ? "Check supply in "+g.unit.toUpperCase() :
      fmt(g.amount)+" "+g.unit.toUpperCase()+" weekly gap")+(g.reason?" · "+g.reason:"")));
    if(!lines.length) lines.push("No matching weekly gaps found for this demand selection.");
    lines.push("Weekly balances use the first delivery date or the start of the week. Unknown supply requires a field check.");
  }
  if(plan.skipped) lines.push(plan.skipped+" lines need review. Totals may be incomplete.");
  return lines;
}
