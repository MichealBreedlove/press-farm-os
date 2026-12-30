import { daysBetween } from "@/lib/forecasting/dates";
import { isIsoDate, plantingLabel } from "@/lib/planting-calendar/compute";
import { isBackup } from "@/lib/planting-calendar/layout";
import { ROTATION_DAYS } from "@/lib/planting-calendar/rotation";
import { CORN_FIELD } from "@/lib/tasks/location";
import { footprint, survey, type FieldGuideData, type Planting } from "./field-guide";

export type SoilEntry = {
  id:string; row:string; day:string; ph:number|null; organic:number|null; notes:string;
};
export type GroundData = {
  past:Planting[]; families:Record<string,string|null>; entries:SoilEntry[];
};
type GroundCrop = {
  id:string; name:string; start:string|null; end:string|null; family:string|null; status:string|null;
};
export type Lane = {id:string; label:string};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const metric = (x:unknown, max:number) => x===null || (typeof x==="number" && Number.isFinite(x) &&
  x>=0 && x<=max && Math.round(x*100)/100===x);

export function readSoil(value:unknown,today:string):SoilEntry|null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const {id,row,day,ph,organic,notes}=value as SoilEntry;
  if (typeof id!=="string" || !uuid.test(id) || typeof row!=="string" ||
    !/^(?:(?:[1-9]|1\d|20)-regular-(?:[1-9]|[1-5]\d|60)|3-corn-[1-8])$/.test(row) ||
    typeof day!=="string" || !isIsoDate(day) || day<"1900-01-01" || day>today ||
    !metric(ph,14) || !metric(organic,100) || typeof notes!=="string" || notes.length>400 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(notes) ||
    (ph===null && organic===null && !notes.trim())) return null;
  return {id,row,day,ph,organic,notes:notes.trim()};
}

// Only the calendar's numbered rows are selectable. No fallback measurements.
export function groundLanes(data:FieldGuideData):Lane[] {
  const {saved}=survey({...data,plantings:[]});
  const lanes=Object.entries(saved?.quadrants??{}).flatMap(([q,shape])=>
    Array.from({length:shape.rows},(_,i)=>({id:q+"-regular-"+(i+1),label:"Q"+q+" · Row "+(i+1)})));
  if (saved?.quadrants[CORN_FIELD.quadrant]) {
    for(let r=1;r<=CORN_FIELD.rows;r++) lanes.push({id:"3-corn-"+r,label:"Q3 · Corn Field "+r});
  }
  return lanes;
}

export function indexGround(data:FieldGuideData,journal:GroundData) {
  const lanes=groundLanes(data);
  const byRow = new Map(lanes.map(l=>[l.id,[] as GroundCrop[]]));
  let unplaced=0;
  const records=new Map([...journal.past,...data.plantings].map(p=>[p.id,p]));
  for (const p of records.values()) {
    if ((p.location_place && p.location_place!=="farm") || p.status==="cancelled" ||
        (p.status==="planned" && isBackup(p))) continue;
    const f=footprint(p);
    if (!f) { unplaced++; continue; }
    const family=p.item_id ? journal.families[p.item_id] : null;
    const crop={id:p.id,name:plantingLabel(p),start:f.starts,end:f.ends,
      family:family && family!=="other"?family:null,status:p.status};
    let missing=false;
    for (const row of new Set(f.rows)) {
      const list=byRow.get([f.q,f.corn?"corn":"regular",row].join("-"));
      if (list) list.push(crop);
      else missing=true;
    }
    if (missing) unplaced++;
  }
  for (const crops of byRow.values()) crops.sort((a,b)=>(b.start??"").localeCompare(a.start??""));
  const entries = new Map<string,SoilEntry[]>();
  for (const entry of journal.entries) {
    const list=entries.get(entry.row)??[];
    list.push(entry);
    entries.set(entry.row,list);
  }
  for (const list of entries.values()) list.sort((a,b)=>b.day.localeCompare(a.day));
  const unmapped=journal.entries.filter(e=>!byRow.has(e.row)).sort((a,b)=>b.day.localeCompare(a.day));
  return {lanes,byRow,entries,unplaced,unmapped};
}

// An in-progress observation belongs to exactly one row, even after the layout changes.
export function journalLane(lanes:Lane[],requested:string|undefined,draftRow?:string):Lane|undefined {
  if (draftRow!==undefined) return lanes.find(l=>l.id===draftRow);
  return lanes.find(l=>l.id===requested)??lanes[0];
}

/** Look through intervening crops. Only a recorded pull confirms the gap.
 * Plans are scheduling conflicts, never proof that a family grew here. */
export function rotationCheck(crops:GroundCrop[],family:string,day:string) {
  const conflicts:GroundCrop[]=[],repeats:GroundCrop[]=[],incomplete:GroundCrop[]=[];
  for (const p of crops) {
    if (!p.start || (p.end && p.end<p.start)) { incomplete.push(p); continue; }
    if (p.start>day) continue;
    if (!p.status) { incomplete.push(p); continue; }
    if (p.status==="planned") {
      if (!p.end || p.end>=day) conflicts.push(p);
      else if ((!p.family || p.family===family) && daysBetween(p.end,day)-1<=ROTATION_DAYS) incomplete.push(p);
      continue;
    }
    if (!p.end || p.end>=day) {
      if (p.status==="terminated" && !p.end) incomplete.push(p);
      else conflicts.push(p);
    } else if (p.status!=="terminated") {
      incomplete.push(p);
    } else if (daysBetween(p.end,day)-1<=ROTATION_DAYS) {
      if (!p.family) incomplete.push(p);
      else if (p.family===family) repeats.push(p);
    }
  }
  return {repeats,conflicts,incomplete};
}
