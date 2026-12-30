import {addDaysISO,todayPacific} from "@/lib/utils";
import {isMeasuredHarvest} from "@/lib/yield-capture/measurement";
import {plantingRowFeet} from "@/lib/planting-calendar/supply";
import type {PlantingRow} from "@/lib/planting-calendar/types";
import {csvCell} from "@/lib/planting-calendar/view";
import {reportPeriod,type Period,type StorageLoss} from "./field";

type Placement=Pick<PlantingRow,"quantity"|"quantity_unit"|"location_quadrant"|"location_rows">;
type Cut={planting_id:string;harvested_on:string;quantity:number;unit:string;source:string;notes:string|null;field_estimate:boolean|null;
  plantings:Partial<Placement> & {item_id:string|null;crop_name:string;variety:string|null;harvest_size:string|null;bed_feet:number|null}|null};
export type Data={
  cuts:Cut[];
  waste:(StorageLoss & {created_at:string})[];
  shifts:{date:string;hours:number|null}[];
  tasks:{due_date:string;type:string;status:string;completed_at:string|null}[];
};
export const fmt=(n:number|null)=>n===null?"—":n.toLocaleString("en-US",{maximumFractionDigits:3});
export function intervals(today:string,span:"7"|"28"){
  const current=reportPeriod(addDaysISO(today,-1),span);
  return {current,prior:reportPeriod(addDaysISO(current.start,-1),span)};
}
type Output={id:string;name:string;unit:string;quantity:number;feet:number|null;perFoot:number|null;entries:number};
const unitName=(u:string)=>u.trim().toUpperCase();
function within(p:Period,d:string){return p.start<=d&&d<=p.end;}
const round=(n:number)=>Math.round(n*1e6)/1e6;
function summarize(data:Data,p:Period){
  const rows=new Map<string,Output>();
  const covered=new Set<string>();
  let excluded=0;
  for(const c of data.cuts){
    if(!within(p,c.harvested_on))continue;
    const f=c.plantings;
    if(!isMeasuredHarvest(c)||!f||!c.unit?.trim()||!Number.isFinite(c.quantity)||c.quantity<0){excluded++;continue;}
    const unit=unitName(c.unit);
    const size=f.harvest_size??"full";
    const id=JSON.stringify([f.item_id,f.crop_name,f.variety,size,unit]);
    const name=[f.crop_name,f.variety,size].filter(Boolean).join(" · ");
    const r=rows.get(id)??{id,name,unit,quantity:0,feet:0,perFoot:null,entries:0};
    r.quantity+=c.quantity;
    r.entries++;
    const key=JSON.stringify([id,c.planting_id]);
    if(!covered.has(key)){
      covered.add(key);
      // Recorded feet apply to each occupied row. Never supply missing historical
      // lengths from today's field layout or count repeat cuts as extra rows.
      const feet=plantingRowFeet({
        bed_feet:f.bed_feet,quantity:f.quantity??null,quantity_unit:f.quantity_unit??null,
        location_quadrant:f.location_quadrant??null,location_rows:f.location_rows??null,
      },{quadrants:{}});
      r.feet=r.feet!==null && feet!==null && Number.isFinite(feet) && feet>0 ? r.feet+feet : null;
    }
    rows.set(id,r);
  }
  const output=[...rows.values()].map(r=>({...r,quantity:round(r.quantity),perFoot:r.feet?round(r.quantity/r.feet):null}))
    .sort((a,b)=>a.unit.localeCompare(b.unit)|| (b.perFoot??-1)-(a.perFoot??-1)||a.name.localeCompare(b.name));
  const waste=new Map<string,{id:string;name:string;unit:string;quantity:number}>();
  let invalidWaste=0;
  for(const w of data.waste){
    const t=Date.parse(w.created_at);
    if(!Number.isFinite(t)||t<Date.parse(p.from)||t>=Date.parse(p.until))continue;
    if(!w.unit?.trim()||!Number.isFinite(w.quantity)||w.quantity<0){invalidWaste++;continue;}
    const unit=unitName(w.unit);
    const id=JSON.stringify([w.item_id,unit]);
    const r=waste.get(id)??{id,name:w.produce_balances.item_name,unit,quantity:0};
    r.quantity=round(r.quantity+w.quantity);
    waste.set(id,r);
  }
  const jobs=new Map<string,{kind:string;due:number;missed:number;unfinished:number}>();
  for(const t of data.tasks){
    if(!within(p,t.due_date)||["cancelled","superseded"].includes(t.status))continue;
    const kind=t.type||"other";
    const r=jobs.get(kind)??{kind,due:0,missed:0,unfinished:0};
    r.due++;
    const done=t.status==="completed"&&t.completed_at&&Number.isFinite(Date.parse(t.completed_at))?
      todayPacific(new Date(t.completed_at)):null;
    if(!done||done>t.due_date)r.missed++;
    if(!done||done>p.end)r.unfinished++;
    jobs.set(kind,r);
  }
  const days=new Map<string,number>();
  const shifts=data.shifts.filter(s=>within(p,s.date));
  let invalidHours=0;
  for(const s of shifts){
    if(s.hours==null||!Number.isFinite(s.hours)||s.hours<0){invalidHours++;continue;}
    days.set(s.date,(days.get(s.date)??0)+s.hours);
  }
  const labor=[...days].map(([day,hours])=>({day,hours:round(hours)})).sort((a,b)=>b.hours-a.hours||a.day.localeCompare(b.day));
  return {start:p.start,end:p.end,output,excluded,invalidHours,invalidWaste,
    hours:!labor.length||invalidHours?null:round(labor.reduce((n,r)=>n+r.hours,0)),labor,
    jobs:[...jobs.values()].sort((a,b)=>b.missed-a.missed||b.due-a.due||a.kind.localeCompare(b.kind)),
    waste:[...waste.values()].sort((a,b)=>a.unit.localeCompare(b.unit)||b.quantity-a.quantity||a.name.localeCompare(b.name))};
}

export function performanceReport(today:string,span:"7"|"28",data:Data){
  const {current,prior}=intervals(today,span);
  return {span,current:summarize(data,current),prior:summarize(data,prior)};
}
export type PerformanceReport=ReturnType<typeof performanceReport>;
export function performanceCsv(report:PerformanceReport){
  const csv=[[ "From","Through","Metric","Group","Unit","Amount","Row feet","Per foot","Past deadline","Unfinished at close" ].join(",")];
  const add=(row:(string|number|null)[])=>csv.push(row.map(s=>csvCell(typeof s==="string"?s.trimStart():s)).join(","));
  for(const p of [report.current,report.prior]){
    const date=[p.start,p.end];
    for(const r of p.output)add([...date,"Measured harvest",r.name,r.unit,r.quantity,r.feet,r.perFoot]);
    for(const r of p.waste)add([...date,"Stock waste",r.name,r.unit,r.quantity]);
    for(const r of p.jobs)add([...date,"Tasks due",r.kind,"tasks",r.due,null,null,r.missed,r.unfinished]);
    for(const r of p.labor)add([...date,"Logged time",r.day,"hours",r.hours]);
    add([...date,"Excluded harvest records","", "entries",p.excluded]);
    add([...date,"Incomplete shifts","", "entries",p.invalidHours]);
    add([...date,"Invalid waste records","", "entries",p.invalidWaste]);
  }
  return csv.join("\r\n");
}
