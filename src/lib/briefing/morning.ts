import {addDaysISO} from "@/lib/utils";
import {fieldRows,type FieldGuideData} from "@/lib/operations/field-guide";
import {flags,weatherAdvice,type Outlook} from "@/lib/operations/weather";
import type {TodayLine} from "@/lib/today";
import type {Alert} from "./alerts";

export type Priority={href:string;title:string;reason:string;order:number;group:"Now"|"Next"|"Plan"};
type Task={due_date:string;priority:number;type?:string;assignee_ids:string[]|null};
type Day={date:string;pending:string[];receiving:string[]};
export type MorningInput={
  today:string;lines:TodayLine[];due:Task[]|null;upcoming:Task[];
  days:Day[]|null;unchecked:number|null;incomplete:boolean;
};
export type Conditions={field:FieldGuideData|null;weather:Outlook[];risks:{alerts:Alert[];skipped:number}|null};
const count=(n:number,label:string)=>n+" "+label+(n===1?"":"s");
export function clearRows(data:FieldGuideData,day:string){
  const {areas,review}=fieldRows(data,day);
  // Stay conservative when a location is unresolved or a future planting has already claimed a row.
  const rows=areas.filter(a=>!a.corn).flatMap(a=>a.rows);
  if(data.today!==day || review.length || !rows.length || rows.some(r=>!r.feet))return null;
  return rows.filter(r=>!r.current.length&&!r.next.length).length;
}

export function morning(input:MorningInput,context:Conditions){
  const {today,days,due,lines,unchecked}=input;
  const {field,weather,risks}=context;
  const end=addDaysISO(today,6);
  const actions=new Map<string,Priority>();
  const warnings:string[]=[];
  const add=(order:number,href:string,title:string,reason="")=>{
    const prior=actions.get(href);
    const entry:Priority={title,reason,href,order,group:order<30?"Now":order<60?"Next":"Plan"};
    if(!prior){ actions.set(href,entry);return; }
    const [a,b]=prior.order<=order?[prior,entry]:[entry,prior];
    actions.set(href,{...a,reason:[a.reason,b.title,b.reason].filter(Boolean).join(" · ")});
  };
  if(input.incomplete || !days || !due)warnings.push("Some dashboard records are unavailable. Refresh to check pending work.");
  const day=days?.find(d=>d.date===today);
  if(day?.pending.length){
    const list=lines.find(l=>l.key==="harvest-"+today);
    add(5,"/admin/orders/"+today,"Pick and pack for "+day.pending.join(" and "),
      list?.text??(unchecked===null?"Check the shared harvest sheet":unchecked?count(unchecked,"unchecked item"):"Check packing and delivery"));
  }
  if(day?.receiving.length)add(23,"/admin/deliveries","Check receiving with "+day.receiving.join(" and "),"Verify named sign-offs");
  for(const l of lines){
    if(day?.pending.length && (l.key==="orders"||l.key==="harvest-"+today))continue;
    const rank=l.key.startsWith("harvest-")?2:l.key==="overdue-orders"?4:l.key==="orders"?5:
      l.key==="receipts"?24:l.key==="sowings"?33:l.key==="replies"?40:l.key==="ready"?61:70;
    add(rank,l.href,l.text);
  }
  if(due){
    const late=due.filter(t=>t.due_date<today).length;
    const open=due.filter(t=>!t.assignee_ids?.length).length;
    const timed=[...due,...input.upcoming].filter(t=>(t.type==="sow"||t.type==="transplant")&&t.due_date<=addDaysISO(today,2));
    if(due.length)add(late||due.some(t=>t.priority===1)?9:32,"/admin/tasks",count(due.length,"task")+" due or ready",
      [late?late+" overdue":"",open?open+" unassigned":""].filter(Boolean).join(" · "));
    if(timed.length)add(timed.some(t=>t.due_date<=today)?8:34,"/admin/tasks",count(timed.length,"planting deadline")+" through "+addDaysISO(today,2));
  }
  if(!risks)warnings.push("Supply estimates unavailable. Check open orders.");
  else {
    const gaps=risks.alerts.filter(r=>r.id.startsWith("risk/")&&r.day<=end&&r.day>=today);
    const shortages=gaps.filter(a=>a.check).sort((a,b)=>a.day.localeCompare(b.day));
    const first=shortages[0]??gaps[0];
    if(first)add(first.day===today?7:31,"/admin/planning",
      [shortages.length?count(shortages.length,"possible shortage"):"",gaps.length>shortages.length?(gaps.length-shortages.length)+" to count":""].filter(Boolean).join(" · "),
      first.title+" · "+first.day+" · "+first.detail);
    if(risks.skipped)warnings.push("Some order lines need a manual supply check.");
  }
  const notices:string[]=[];
  for(const town of ["Yountville","St. Helena"]){
    const d=weather.find(w=>w.town===town)?.days.find(d=>d.day===today);
    if(!d){warnings.push("No current outdoor forecast for "+town+".");continue;}
    const alerts=flags(d);
    if(alerts.length)notices.push(town+" · "+alerts.map(a=>weatherAdvice[a].title).join(", "));
  }
  add(notices.length?11:45,"/admin/operations/irrigation","Check irrigation",notices.join(" / ")||"Check moisture at root depth and inspect covered trays separately.");
  const free=field?clearRows(field,today):null;
  if(free===null)add(46,"/admin/field-guide","Verify row availability","Check measurements and unresolved locations before planting.");
  else add(65,"/admin/field-guide",count(free,"measured row")+" with no bookings","Excludes partial rows and future reservations.");
  return {today,warnings,actions:[...actions.values()].sort((a,b)=>a.order-b.order||a.title.localeCompare(b.title))};
}
