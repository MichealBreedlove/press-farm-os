import { addDays, daysBetween } from "@/lib/forecasting/dates";
import { hasTrayStage, numberedCornRows, parseRows } from "@/lib/planting-calendar/compute";
import { feetPerRow, isBackup, type FieldLayout } from "@/lib/planting-calendar/layout";
import { measuredRates, type MeasuredRate } from "./field-history";
import { balances, trySupply, type Balance, type PlanningData } from "./plan";
import { WEEKS, type Field, type Picked } from "./supply";

export type DatedField = Field & { sow_date: string | null; transplant_date: string | null };
type Hold = { from:string; through:string; feet:number };
type Row = { label:string; feet:number; holds:Hold[] };
type Evidence = MeasuredRate & { itemId:string; variety:string };
export type SuccessionData = { rows:Row[]; unresolved:number; yields:Evidence[] };
type Run = { sow:string; harvest:string; amount:number };

/** Project only measured rows and anonymous intervals. Treat unconfirmed
 * pull dates as occupied, even when the harvest window is in the past. */
export function successionData(today:string, layout:FieldLayout, fields:DatedField[], picks:Picked[], needed:ReadonlySet<string | null>): SuccessionData {
  const rows = new Map<string,Row>();
  let unresolved = 0;
  for (const [q,shape] of Object.entries(layout.quadrants)) {
    if (!shape.rowFeet) continue;
    for (let r=1;r<=shape.rows;r++) rows.set(q+"/"+r,{label:"Q"+q+" · Row "+r,feet:shape.rowFeet,holds:[]});
  }
  const grouped = new Map<string,Picked[]>();
  for (const h of picks) {
    const group = grouped.get(h.planting_id) ?? [];
    group.push(h);
    grouped.set(h.planting_id,group);
  }
  const learned = measuredRates(today,fields,grouped);
  const yields = new Map<string,Evidence>();
  for (const p of fields) {
    if (p.status === "terminated") {
      if (p.location_place !== "farm" || !p.item_id || !needed.has(p.item_id)) continue;
      const unit = grouped.get(p.id)?.[0]?.unit?.trim().toLowerCase();
      if (!unit) continue;
      const variety = p.variety?.trim() ?? "";
      const key = JSON.stringify([p.item_id,variety.toLowerCase(),p.harvest_size ?? "full",unit]);
      if (yields.has(key)) continue;
      const rate = learned(p,unit);
      if (rate) yields.set(key,{...rate,itemId:p.item_id,variety});
      continue;
    }
    if (p.status === "cancelled" || (p.location_place && p.location_place !== "farm")) continue;
    if (p.status === "planned" && isBackup(p)) continue;
    const quadrant = p.location_quadrant;
    // These are separate map lanes. Never offer them for a numbered Q3 run.
    if (numberedCornRows(quadrant, p.location_rows).length) continue;
    const numbers = parseRows(p.location_rows);
    if (!quadrant || !numbers.length || numbers.some(r=>!rows.has(quadrant+"/"+r))) unresolved++;
    if (!quadrant) continue;
    // "planted" means sown. A crop can still be in trays until the
    // transplant step changes its status to "growing".
    const inTrays = p.status === "planted" && hasTrayStage(p) && p.sow_date! <= today &&
      p.transplant_date! > today && (!p.harvest_start || p.transplant_date! <= p.harvest_start) &&
      (!p.termination_date || p.transplant_date! <= p.termination_date);
    const from = p.status === "planned" ? p.transplant_date || p.sow_date || today :
      inTrays ? p.transplant_date! : today;
    const through = p.termination_date && p.termination_date >= from ? p.termination_date : "9999-12-31";
    const occupied = !numbers.length ? [...rows].filter(([key])=>key.startsWith(quadrant+"/")).map(([,row])=>row) :
      numbers.flatMap(r=>rows.get(quadrant+"/"+r) ?? []);
    for (const row of occupied) row.holds.push({from,through,feet:(numbers.length && feetPerRow(p)) || row.feet});
  }
  return { rows:[...rows.values()], unresolved, yields:[...yields.values()] };
}

function harvestSize(row:Balance) {
  const sizes = new Set(row.demand.map(d=>!d.variant || /^size full$/i.test(d.variant) ? "full" :
    /^size baby$/i.test(d.variant) ? "baby" : null));
  return sizes.size === 1 ? [...sizes][0] : null;
}

export function fieldYields(row:Balance, space?:SuccessionData) {
  const size = harvestSize(row);
  return space?.yields.filter(r=>r.itemId===row.item.id && r.size===size && r.unit===row.unit) ?? [];
}

// Reconcile all kitchens for this crop using the same orders/estimates choice
// and pack-specific field checks as the demand panel. Stop at the first gap
// in evidence. Never repeat an event, unknown supply or different variety.
export function repeatTarget(data:PlanningData, row:Balance, estimates:boolean, trials:Record<string,string>) {
  const size = harvestSize(row);
  if (!size || data.skipped > 0) return null;
  const sameCrop = data.forecast.filter(d=>d.itemId===row.item.id);
  const scoped = { ...data, items:[row.item], windows:data.windows.filter(w=>w.itemId===row.item.id),
    bookings:data.bookings.filter(b=>b.itemId===row.item.id),
    forecast:estimates ? sameCrop : sameCrop.filter(d=>d.booked>0).map(d=>({...d,estimate:d.booked})),
  };
  let count = 0, target = Infinity, offset = 6;
  for (let i=row.week;i<WEEKS;i++) {
    const match = i===row.week ? row : balances(scoped,i).find(r=>r.id===row.id);
    if (!match || harvestSize(match)!==size || match.demand.some(d=>d.eventQty>0 || d.kitchen==="events")) break;
    const trial = trials[i+"/"+row.id];
    const checked = trySupply(match,trial);
    if (trial && checked===match) break;
    if (checked.supply == null || checked.status !== "Short") break;
    if (row.item.seasonal_months?.length && !row.item.seasonal_months.includes(Number(match.by.slice(5,7)))) break;
    offset = Math.min(offset,daysBetween(match.start,match.by));
    target = Math.min(target,checked.need-checked.supply);
    count++;
  }
  const amount = Math.floor(target*1000 + 1e-7)/1000;
  return count > 1 && amount > 0 ? { weeks:count, amount, first:addDays(row.start,offset) } : null;
}

function room(row:Row, from:string, through:string) {
  // The peak can only increase when another hold starts. Subtract it for
  // the whole run so the suggested space is usable every day.
  const overlapping = row.holds.filter(h=>h.through>=from && h.from<=through);
  const days = new Set(overlapping.map(h=>h.from>from ? h.from : from));
  let peak = 0;
  for (const day of days) {
    const inUse = overlapping.reduce((sum,h)=>sum+(h.from<=day && h.through>=day ? h.feet : 0),0);
    peak = Math.max(peak,inUse);
  }
  return Math.floor((row.feet-peak)*10+1e-8)/10;
}

/** Each trial reserves its field space from direct sowing or transplant
 * through the pull date, inclusive. Never reserve a row during tray growth. */
export function fitRuns(today:string, runs:Run[], duration:number, space?:SuccessionData,
  options: { onlyRow?:string; wholeFeet?:boolean; indoorWeeks?:number } = {}) {
  const rows = space?.rows.filter(r=>!options.onlyRow || r.label===options.onlyRow)
    .map(r=>({...r,holds:[...r.holds]})) ?? [];
  const lead = options.indoorWeeks ?? 0;
  return runs.map(run=>{
    const fieldStart = addDays(run.sow,lead * 7);
    const through = addDays(run.harvest,duration-1);
    const locations: { label:string; feet:number }[] = [];
    let left = run.amount;
    if (run.sow >= today && Number.isInteger(lead) && lead >= 0 && lead <= 52 && fieldStart < run.harvest) {
      const usable = rows.map(row=>{
        const free = room(row,fieldStart,through);
        // Calendar quantities are whole feet. Never round up a measured row.
        return {row,free:options.wholeFeet ? Math.floor(free) : free};
      }).filter(r=>r.free>0)
        .sort((a,b)=>b.free-a.free);
      for (const {row,free} of usable) {
        const feet = Math.min(left,free);
        locations.push({label:row.label,feet});
        row.holds.push({from:fieldStart,through,feet});
        left = Math.round((left-feet)*10)/10;
        if (left <= 0) break;
      }
    }
    return { ...run, fieldStart, through, locations, left };
  });
}

export function traySpace(today:string, runs:Run[]) {
  const future = runs.filter(r=>r.sow>=today);
  return future.reduce((peak,r)=>Math.max(peak,future.reduce((sum,j)=>sum+(j.sow<=r.sow && j.harvest>=r.sow ? j.amount : 0),0)),0);
}
