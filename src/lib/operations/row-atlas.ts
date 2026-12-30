import { isIsoDate, plantingLabel } from "@/lib/planting-calendar/compute";
import { fieldRows, type FieldGuideData } from "./field-guide";

type Row = ReturnType<typeof fieldRows>["areas"][number]["rows"][number];
type Booking = Row["current"][number];

export function pickingWindow(f:Booking, day:string) {
  const {harvest_start:first,harvest_end:last}=f.crop;
  // A first pick alone is a date, not an indefinite harvest window.
  if (!isIsoDate(first) || (last && !isIsoDate(last))) return null;
  const end=last || first;
  if ((f.starts && first<f.starts) || first>end || (f.ends && first>f.ends)) return null;
  const through=f.ends && f.ends<end ? f.ends : end;
  if (day>through) return null;
  return {date:day>first?day:first,first,through,crop:plantingLabel(f.crop)};
}

function rowState(row:Row,day:string) {
  const bookings=row.current.concat(row.next);
  const picks=bookings.flatMap(f=>{
    const pick=pickingWindow(f,day);
    return pick?[pick]:[];
  }).sort((a,b)=>a.date.localeCompare(b.date));
  const occupied=!!row.current.length;
  const review=row.status==="Check dates" || row.over || !row.feet;
  const free=review || !row.feet ? null : Math.max(0,Math.round((row.feet-row.used)*10)/10);
  const picking=picks[0]?.date===day;
  const label=row.crops.join(", ") || (row.next.length?"Next · "+plantingLabel(row.next[0].crop):"No booking");
  const keywords=[row.name,...bookings.map(f=>plantingLabel(f.crop))].join(" ").toLowerCase();
  return {...row,occupied,picking,pick:picks[0]??null,free,review,label,keywords};
}

export function rowAtlas(data:FieldGuideData,day:string) {
  const map=fieldRows(data,day);
  const areas=map.areas.map(area=>({...area,rows:area.rows.map(row=>rowState(row,day))}));
  const rows=areas.flatMap(a=>a.rows);
  const measured=rows.filter(r=>r.feet!=null);
  const total=measured.reduce((n,r)=>n+r.feet!,0);
  const free=measured.reduce((n,r)=>n+(r.free??0),0);
  const occupied=measured.reduce((n,r)=>n+Math.min(r.feet!,r.used),0);
  return {areas,rows,review:map.review,total,free,occupied,check:Math.max(0,total-occupied-free)};
}

export type AtlasRow = ReturnType<typeof rowAtlas>["rows"][number];
export const filters={
  "All rows":()=>true,
  "Space now":(r:AtlasRow)=>(r.free??0)>0,
  "Occupied":(r:AtlasRow)=>r.occupied,
  "Harvest now":(r:AtlasRow)=>r.picking,
  "Upcoming":(r:AtlasRow)=>!!r.next.length,
  "Check":(r:AtlasRow)=>r.review,
};
