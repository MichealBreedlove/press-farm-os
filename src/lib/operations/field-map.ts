import { parseRows } from "@/lib/planting-calendar/compute";
import { formatLocation, type TaskLocation } from "@/lib/tasks/location";
import type { CrewData, CrewWork } from "./crew";
import { boxSite, fieldSite, sites, type Box, type BoxCrop, type Field, type History, type Place, type Places, type Site, type Tray } from "./places";

export type MapSpot = {
  id: string; section: string; place: Place; label: string; feet?: number | null;
  fields: Field[]; history: History[]; tasks: CrewWork[]; trays: Tray[]; crops: BoxCrop[]; box?: Box;
};

const clean = (name: string) => name.toLowerCase().trim().replace(/\s+/g," ");
const compare = new Intl.Collator("en-US",{numeric:true,sensitivity:"base"});
export const cropName = (f: Field) => [f.crop_name,f.variety].filter(Boolean).join(" · ");

// Use the calendar's row parser for both tasks and plantings. A row number in
// another garden must never place a task on a numbered field row.
export function mapSections(data: Places, crew: CrewData | null, site: Site, search: string) {
  const spots = new Map<string,MapSpot>();
  function spot(id: string, section: string, place: Place, label: string): MapSpot {
    const old = spots.get(id);
    if (old) return old;
    const next: MapSpot = { id, section, place, label, fields:[], history:[], tasks:[], trays:[], crops:[] };
    spots.set(id,next);
    return next;
  }
  const row = (q: number, r: number) => spot("q"+q+":r"+r,"Quadrant "+q,"farm","Row "+r);
  for (const [key,quadrant] of Object.entries(data.layout?.quadrants ?? {})) {
    for (let i=1;i<=quadrant.rows;i++) row(Number(key),i).feet = quadrant.rowFeet;
  }
  const boxes = new Map<string,MapSpot>();
  for (const b of data.boxes) {
    const place = boxSite(b.location);
    const target = spot("box:"+b.id,sites[place]+" · Planters",place,b.name);
    target.box = b;
    boxes.set(b.id,target);
  }
  for (const c of data.boxCrops) boxes.get(c.box_id)?.crops.push(c);
  for (const tray of data.trays) {
    const shelf = tray.location?.trim() || "Shelf not set";
    spot("shelf:"+clean(shelf),"Greenhouse · Trays","greenhouse",shelf).trays.push(tray);
  }

  // Named growing areas are data-driven. Keep distinct locations even when
  // they sit outside the saved layout. Do not guess which box a general job is for.
  const named = new Map<string,MapSpot[]>();
  for (const area of spots.values()) {
    if (!area.trays.length && !area.box) continue;
    const key = area.place+"/"+clean(area.label);
    named.set(key,[...(named.get(key) ?? []),area]);
  }
  function destinations(location: TaskLocation, text?: string | null) {
    const place = fieldSite(location.location_place);
    const q = location.location_quadrant;
    if (place === "farm" && q) {
      const rows = parseRows(location.location_rows);
      if (rows.length) return rows.map(r => row(q,r));
    }
    // A shelf or box number is part of its name. The general task formatter
    // calls any string containing digits a row, which would lose exact matches.
    const raw = location.location_rows?.trim();
    const detail = !q && raw && /[a-z]/i.test(raw) ? raw : formatLocation({...location,location_place:null});
    const name = [text?.trim(),detail].filter(Boolean).join(" · ") || "No specific spot";
    const key = place+"/"+clean(name);
    const exact = named.get(key);
    if (place !== "unplaced" && exact?.length === 1) return exact;
    return [spot("area:"+key,sites[place]+" · Other areas",place,name)];
  }
  for (const f of data.fields) for (const s of destinations(f,f.location)) s.fields.push(f);
  for (const h of data.history ?? []) for (const s of destinations(h.field,h.field.location)) s.history.push(h);
  for (const t of crew?.work ?? []) {
    if (!t.done) for (const s of destinations(t)) s.tasks.push(t);
  }
  const find = clean(search);
  const sections = new Map<string,MapSpot[]>();
  for (const s of spots.values()) {
    if (site !== "all" && s.place !== site) continue;
    if (find && !clean([s.section,s.label,s.box?.location,...s.crops.map(c=>c.name),...s.tasks.map(t=>t.title),
      ...s.trays.flatMap(t=>[t.crop,t.tray_label,t.status]),...s.fields.flatMap(f=>[cropName(f),f.location]),
      ...s.history.map(h=>cropName(h.field))].join(" ")).includes(find)) continue;
    const section = sections.get(s.section) ?? [];
    section.push(s);
    sections.set(s.section,section);
  }
  const rank = (name:string) => name.startsWith("Quadrant ") ? 0 : name.endsWith("Other areas") ? 2 : 1;
  return [...sections].sort(([a],[b])=>rank(a)-rank(b) || compare.compare(a,b)).map(([name,items])=>({
    name, items:items.sort((a,b)=>compare.compare(a.label,b.label)),
  }));
}
