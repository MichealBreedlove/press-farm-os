import { isIsoDate, numberedCornRows, parseRows, plantingLabel } from "@/lib/planting-calendar/compute";
import { feetPerRow, isBackup, sanitizeFieldLayout, type FieldLayout } from "@/lib/planting-calendar/layout";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import { CORN_FIELD } from "@/lib/tasks/location";

export type Planting = {item_id?:string|null} & Pick<PlantingRow, "id" | "crop_name" | "variety" | "status" | "sow_date" |
  "transplant_date" | "harvest_start" | "harvest_end" | "termination_date" | "location_place" |
  "location_quadrant" | "location_rows" | "bed_feet" | "quantity" | "quantity_unit">;
export type FieldGuideData = {
  today: string;
  plantings: Planting[];
  // An absent row is different from an existing row with a null value.
  setting: { value: string | null } | null;
};
export type Measurements = Record<number,{ rows:string; rowFeet:string }>;
type Bounds = { rows:number; rowFeet:number };
type Footprint = { crop:Planting; q:number; rows:number[]; corn:boolean; starts:string | null; ends:string | null };
const positive = (v:unknown, max:number) => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max;
const quadrantKey = (s:string) => /^[1-9]\d?$/.test(s) && positive(Number(s),20);
const record = (x:unknown):x is Record<string,unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
const validFeet = (x:unknown) => typeof x === "number" && x > 0 && x <= 500 && Number.isInteger(x*10);

// Refuse to edit corrupted settings. Returning calendar defaults would make
// unsurveyed lengths available to the planning engine.
function existing(value:string | null | undefined) {
  if (!value) return { raw:{}, quadrants:{} } as {raw:Record<string,unknown>;quadrants:Record<string,unknown>};
  let raw:unknown;
  try { raw = JSON.parse(value); } catch { return null; }
  if (!record(raw) || !record(raw.quadrants) || !Object.keys(raw.quadrants).length) return null;
  for (const [key, entry] of Object.entries(raw.quadrants)) {
    if (!quadrantKey(key) || !record(entry) || !positive(entry.rows,60) ||
        (entry.rowFeet != null && !validFeet(entry.rowFeet))) return null;
  }
  return {raw,quadrants:raw.quadrants};
}

export function footprint(p:Planting): Footprint | null {
  const q = p.location_quadrant;
  if (!q || !positive(q,20)) return null;
  const corn = numberedCornRows(q,p.location_rows);
  const label = (p.location_rows ?? "").replace(/rows?/gi,"").trim();
  if (!corn.length && (!/^\d{1,2}(?:\s*[-–—]\s*\d{1,2})?(?:\s*[,;&+]\s*\d{1,2}(?:\s*[-–—]\s*\d{1,2})?)*$/.test(label)
    || label.match(/\d+/g)?.some(n=>!positive(Number(n),60)))) return null;
  const rows = corn.length ? corn : parseRows(label);
  if (!rows.length) return null;
  const start = p.transplant_date || p.sow_date;
  // Last pick is not proof a row has been cleared.
  return {crop:p,q,rows,corn:!!corn.length, starts:isIsoDate(start) ? start : null,
    ends:isIsoDate(p.termination_date) ? p.termination_date : null};
}

export function survey(data:FieldGuideData) {
  const prior = existing(data.setting?.value);
  const saved = prior ? sanitizeFieldLayout(prior.raw) : null;
  const required: Record<number,Bounds> = {};
  const init = (q:number) => required[q] ??= {rows:0,rowFeet:0};
  for (const q of saved ? Object.keys(saved.quadrants).map(Number) : [1,2,3,4]) init(q);
  const bookings:Footprint[] = [];
  const review:Planting[] = [];
  for (const p of data.plantings) {
    if (p.status === "terminated" || p.status === "cancelled" || (p.status === "planned" && isBackup(p))) continue;
    if (p.location_place && p.location_place !== "farm") continue;
    const f = footprint(p);
    if (!f) { review.push(p); continue; }
    if (!f.corn) {
      const bound = init(f.q);
      bound.rows = Math.max(bound.rows,...f.rows);
      bound.rowFeet = Math.max(bound.rowFeet,feetPerRow(p) ?? 0);
    }
    bookings.push(f);
  }
  const draft:Measurements = {};
  for (const q of Object.keys(required).map(Number)) {
    const v = saved?.quadrants[q];
    draft[q] = {rows:String(v?.rows ?? ""),rowFeet:String(v?.rowFeet ?? "")};
  }
  return {saved,required,bookings,review,draft,invalid:!prior};
}

export function readMeasurements(draft:Measurements, required:Record<number,Bounds>): FieldLayout | null {
  const quadrants:FieldLayout["quadrants"] = {};
  for (const [key,v] of Object.entries(draft)) {
    if (!/^\d{1,2}$/.test(v.rows.trim()) || !/^\d{1,3}(?:\.\d)?$/.test(v.rowFeet.trim())) return null;
    quadrants[Number(key)] = {rows:Number(v.rows),rowFeet:Number(v.rowFeet)};
  }
  return validate({quadrants},required);
}

function validate(raw:unknown, required:Record<number,Bounds>):FieldLayout | null {
  if (!record(raw) || !record(raw.quadrants)) return null;
  const qs = raw.quadrants;
  if (Object.keys(required).some(k=>!Object.prototype.hasOwnProperty.call(qs,k))) return null;
  for (const [k,v] of Object.entries(qs)) {
    const bounds=required[Number(k)];
    if (!quadrantKey(k) || !record(v) || !positive(v.rows,60) || !validFeet(v.rowFeet) ||
      (bounds && (Number(v.rows)<bounds.rows || Number(v.rowFeet)<bounds.rowFeet))) return null;
  }
  return sanitizeFieldLayout(raw);
}

export function serializeMeasurements(data:FieldGuideData,raw:unknown):string | null {
  const prior=existing(data.setting?.value);
  const next=validate(raw,survey(data).required);
  if (!prior || !next) return null;
  const quadrants = {...prior.quadrants};
  for (const [key,entry] of Object.entries(next.quadrants)) {
    const old = prior.quadrants[key];
    quadrants[key]={...(record(old) ? old : {}),...entry};
  }
  const json=JSON.stringify({...prior.raw,quadrants});
  return json.length <= 5000 ? json : null;
}

export function fieldRows(data:FieldGuideData, day:string) {
  const {saved,required,bookings,review}=survey(data);
  const byRow=new Map<string,Footprint[]>();
  const key=(q:number,row:number,corn:boolean)=> [q,corn?"corn":"regular",row].join("-");
  for (const f of bookings) for (const row of f.rows) {
    const k=key(f.q,row,f.corn);
    const list=byRow.get(k) ?? [];
    list.push(f);
    byRow.set(k,list);
  }
  function area(q:number, count:number, corn:boolean) {
    const measured=saved?.quadrants[q];
    const name="Q"+q+(corn?" "+CORN_FIELD.name:"");
    const rows=Array.from({length:count},(_,i)=>{
      const id=key(q,i+1,corn);
      const feet=(!corn && measured && i<measured.rows) ? measured.rowFeet : null;
      const list=byRow.get(id) ?? [];
      const current=list.filter(f=>(!f.starts || f.starts<=day) && (!f.ends || f.ends>=day));
      const next=list.filter(f=>f.starts && f.starts>day).sort((a,b)=>a.starts!.localeCompare(b.starts!));
      const crops=[...new Set(current.map(f=>plantingLabel(f.crop)))];
      const unknown=current.some(f=>!f.starts || !f.ends);
      const whole=new Set<string>();
      let used=0;
      for (const f of current) {
        const n=feetPerRow(f.crop);
        if (n===null) whole.add(f.crop.crop_name.trim().toLowerCase());
        else used+=n;
      }
      if (feet) used+=whole.size*feet;
      const over=feet!=null && used>feet+0.00001;
      const status=over ? "Check space" : !current.length ? (next.length ? "Upcoming" : "No booking") :
        unknown ? "Check dates" : feet && used<feet ? "Part used" : "Booked";
      return {id,name:name+" row "+(i+1),row:i+1,current,next,crops,status,feet,used,over};
    });
    return {name,rows,corn};
  }
  const areas=Object.entries(required).map(([key,b])=>area(Number(key),Math.max(b.rows,saved?.quadrants[Number(key)]?.rows ?? 0),false));
  if (required[CORN_FIELD.quadrant] || bookings.some(f=>f.corn)) areas.push(area(CORN_FIELD.quadrant,CORN_FIELD.rows,true));
  return {areas,review};
}

export function sampleFieldGuide():FieldGuideData {
  const crop:Planting={
    id:"golden",crop_name:"Golden Frills Mustard",variety:null,status:"growing",sow_date:"2027-01-02",
    transplant_date:null,harvest_start:"2027-02-10",harvest_end:"2027-02-25",termination_date:"2027-02-28",
    location_place:"farm",location_quadrant:3,location_rows:"1",quantity:null,quantity_unit:null,bed_feet:10,
  };
  return {today:"2027-01-15",setting:{value:JSON.stringify({quadrants:{1:{rows:3,rowFeet:20},3:{rows:4,rowFeet:null}}})},
    plantings:[crop,{...crop,id:"red",crop_name:"Red Frills Mustard",location_rows:"2",bed_feet:null},
      {...crop,id:"basil",crop_name:"Basil",location_rows:"3",status:"planned",sow_date:"2027-01-22"},
      {...crop,id:"corn",crop_name:"Corn",location_rows:"Corn Field 1-3",bed_feet:null}]};
}
