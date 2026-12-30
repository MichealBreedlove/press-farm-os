import { addDays } from "@/lib/forecasting/dates";
import { balances, extendedHarvest, recipe, sowings, type Balance, type PlanningData } from "@/lib/planning/plan";
import { fitRuns, traySpace } from "@/lib/planning/succession";
import { WEEKS } from "@/lib/planning/supply";

export type Rotation = {
  key:string; name:string; unit:string; week:number; weeks:number; target:number;
  sow:string; first:string; runs:number; feet:number; room:string; holds:string[];
  extension?:string|null; fromForecast:boolean; trays:boolean; usable:boolean; checkDate:boolean;
};
export type Gap = {name:string; unit:string; by:string; amount:number|null; week:number; booked:number; reason:string};
export type Pick = {name:string; unit:string; quantity:number; day:string; kitchen:string; variant:string};
export type CropRate = {name:string; unit:string; rate:number; source:string};
export type Outlook = {
  rotations:Rotation[]; gaps:Gap[]; blocked:number; picks:Pick[]|null; skipped:number;
  rows:number; unresolved:number; rates:CropRate[]; below:string[];
};

function eligible(row:Balance) {
  return row.supply != null && row.status==="Short" && !row.item.is_archived &&
    (!row.item.seasonal_months?.length || row.item.seasonal_months.includes(Number(row.by.slice(5,7)))) &&
    row.demand.every(d=>!d.eventQty && d.kitchen!=="events" && (!d.variant || /^size (baby|full)$/i.test(d.variant))) &&
    new Set(row.demand.map(d=>/^size baby$/i.test(d.variant) ? "baby" : "full")).size===1;
}

// Compute balances once per week. Treat an event, unknown pack, off-season date,
// missing supply or a gap in demand as the end of a recurring run.
export function outlook(data:PlanningData, estimates=false):Outlook {
  const scoped = estimates ? data : {...data,forecast:data.forecast.filter(d=>d.booked>0).map(d=>({...d,estimate:d.booked}))};
  const missing = estimates ? data.skipped : data.skippedUpcoming ?? data.skipped;
  const byCrop = new Map<string,Balance[]>();
  const gaps:Gap[] = [];
  for (let w=0;w<WEEKS;w++) {
    for (const row of balances(scoped,w)) {
      if (!row.need || row.item.is_archived || (row.status!=="Short" && row.supply!=null)) continue;
      gaps.push({name:row.item.name,unit:row.unit,week:w,by:row.by,booked:row.booked,
        amount:row.supply==null ? null : Math.round((row.need-row.supply)*1000)/1000,
        reason:row.reasons.join(" ")});
      if (missing || !eligible(row)) continue;
      const list=byCrop.get(row.id) ?? [];
      list.push(row);
      byCrop.set(row.id,list);
    }
  }
  const plans:Rotation[]=[];
  let blocked=0;
  for (const rows of byCrop.values()) {
    let index=0;
    while (index<rows.length) {
      const start=rows[index++];
      const r=recipe(start,data.crops);
      const same=[start];
      const baby=(row:Balance)=>row.demand.some(d=>/^size baby$/i.test(d.variant));
      while(index<rows.length && rows[index].week===start.week+same.length && baby(start)===baby(rows[index])) same.push(rows[index++]);
      if (same.length<2) continue;
      // A later part of a run can still be sown after the first deadline was missed.
      while(same.length>=2 && r.days) {
        const earliest=same.map((s,i)=>addDays(s.by,-7*i)).sort()[0];
        if (addDays(earliest,-r.days)>=data.today) break;
        same.shift();
      }
      if(same.length<2){blocked++;continue;}
      const row=same[0], base=recipe(row,data.crops);
      const target=Math.floor(Math.min(...same.map(s=>s.need-s.supply!))*1000+1e-7)/1000;
      const first=same.map((s,i)=>addDays(s.by,-7*i)).sort()[0];
      const runs=sowings(first,row.unit,target,same.length,base);
      if (!runs.length || !base.harvestDays || runs[0].sow<data.today) {blocked++;continue;}
      const trays=base.method==="trays";
      plans.push({key:row.id,name:row.item.name,unit:row.unit,week:row.week,weeks:same.length,target,
        sow:runs[0].sow,first,runs:runs.length,feet:runs.reduce((sum,s)=>sum+s.amount,0),
        room:trays ? "Check capacity for "+traySpace(data.today,runs)+" simultaneous trays" : "",
        extension:trays ? null : extendedHarvest(first,same.length,base.harvestDays),
        holds:[],usable:false,trays,checkDate:same.some(s=>s.reasons.some(reason=>reason.startsWith("Check timing"))),fromForecast:same.some(s=>s.need>s.booked),
      });
    }
  }
  // Reserve only complete field fits within this simulation, never in the live calendar.
  // Confirmed orders take priority over history-based suggestions.
  const space=data.succession ? {...data.succession,rows:data.succession.rows.map(r=>({...r,holds:[...r.holds]}))} : undefined;
  const rowMap=new Map(space?.rows.map(r=>[r.label,r]));
  plans.sort((a,b)=>Number(a.fromForecast)-Number(b.fromForecast)||a.sow.localeCompare(b.sow)||a.name.localeCompare(b.name));
  for (const plan of plans) {
    if (plan.trays) continue;
    if (!space?.rows.length || space.unresolved) {plan.room="Confirm row measurements and locations";continue;}
    const row=byCrop.get(plan.key)!.find(r=>r.week===plan.week)!;
    const base=recipe(row,data.crops);
    const fits=fitRuns(data.today,sowings(plan.first,plan.unit,plan.target,plan.weeks,base),
      base.harvestDays!,space,{wholeFeet:true,
        indoorWeeks:row.item.sow_method==="transplant" ? row.item.indoor_start_weeks ?? 0 : 0});
    if (!fits.length || fits.some(f=>f.left>0)) {plan.room="Insufficient free space for the complete run";continue;}
    for (const fit of fits) for (const loc of fit.locations) {
      rowMap.get(loc.label)!.holds.push({from:fit.fieldStart,through:fit.through,feet:loc.feet});
      const start=fit.fieldStart===fit.sow ? fit.sow : "Sow "+fit.sow+" · Plant out "+fit.fieldStart;
      plan.holds.push(start+" · "+loc.label+" · "+loc.feet+" ft through "+fit.through);
    }
    plan.room="Fits measured rows";
    plan.usable=true;
  }
  const items=new Map(data.items.map(i=>[i.id,i]));
  const rates:CropRate[]=[], below:string[]=[];
  for (const item of data.items) {
    if(item.is_archived || item.category==="micros_leaves" || !item.yield_unit || !(Number(item.yield_per_row_ft)>0)) continue;
    rates.push({name:item.name,unit:item.yield_unit,rate:Number(item.yield_per_row_ft),source:"Catalog"});
  }
  for (const y of space?.yields ?? []) {
    const item=items.get(y.itemId);
    if(!item || item.is_archived || !(y.perFoot>0)) continue;
    const name=[item.name,y.variety,y.size].filter(Boolean).join(" · ");
    rates.push({name,unit:y.unit,rate:y.perFoot,source:y.plantings+" measured plantings"});
    if (y.size==="full" && y.unit===item.yield_unit?.toLowerCase() && y.perFoot<Number(item.yield_per_row_ft)) {
      below.push(name+" had a median yield of "+y.perFoot+" "+y.unit.toUpperCase()+"/ft against "+item.yield_per_row_ft+" in the catalog.");
    }
  }
  const picks=data.openBookings?.map(b=>({name:items.get(b.itemId)?.name ?? "Check order",unit:b.unit,quantity:b.qty,day:b.day,
    kitchen:data.kitchens[b.kitchen] ?? b.kitchen,variant:b.variant})) ?? null;
  return {rotations:plans,gaps,blocked,picks,skipped:missing,rows:space?.rows.length??0,
    unresolved:space?.unresolved??0,rates,below};
}
