import { addDays } from "@/lib/forecasting/dates";
import { extendedHarvest, recipe, sowings, type Balance, type PlanningData } from "@/lib/planning/plan";
import { fitRuns, type SuccessionData } from "@/lib/planning/succession";
import { MAX_PLANTING_BATCH } from "@/lib/planting-calendar/sanitize";
import type { Rotation } from "./outlook";

type Run = ReturnType<typeof sowings>[number];
type Windows = NonNullable<PlanningData["sowingWindows"]>;
type Fit = ReturnType<typeof fitRuns>;

export function datesFor(runs:Run[], duration:number, indoor:number) {
  return runs.map(run=>({...run, plantOut:indoor ? addDays(run.sow,7*indoor) : null,
    through:addDays(run.harvest,duration-1)}));
}

/** A proposal is an in-memory reservation. Never change the measured map.
 * Prior proposals also block a second pack for the same crop on the same day. */
export function proposeRows(data:PlanningData,space:SuccessionData,rows:Balance[],plan:Rotation,
  windows:Windows, rowMap:Map<string,SuccessionData["rows"][number]>) {
  const start=rows.findIndex(r=>r.week===plan.week);
  const source=rows.slice(start,start+plan.weeks);
  const item=source[0].item;
  const indoor=item.sow_method==="transplant" ? item.indoor_start_weeks??0 : 0;
  if (data.sowingWindows===null) { plan.room="Refresh to verify existing sowing dates"; return; }
  if (!["direct_seed","transplant"].includes(item.sow_method??"") ||
      !Number.isInteger(indoor) || indoor<0 || indoor>52 || (item.sow_method==="transplant" && !indoor)) {
    plan.room="Check starting method and tray timing"; return;
  }
  const conflict=(run:Run)=>windows.some(w=>w.from<=run.sow && run.sow<=w.to);
  const fit=(runs:Run[],days:number)=>fitRuns(data.today,runs,days,space,{wholeFeet:true,indoorWeeks:indoor});
  function usable(fits:Fit) {
    return fits.length>0 && fits.every(f=>!f.left && f.locations.length) &&
      fits.reduce((sum,f)=>sum+f.locations.length,0)<=MAX_PLANTING_BATCH;
  }
  function reserve(r:Rotation,fits:Fit) {
    for (const f of fits) {
      windows.push({itemId:item.id,from:f.sow,to:f.sow});
      for (const loc of f.locations) {
        rowMap.get(loc.label)!.holds.push({from:f.fieldStart,through:f.through,feet:loc.feet});
        const start=f.fieldStart===f.sow ? f.sow : "Sow "+f.sow+" · Plant out "+f.fieldStart;
        r.holds.push(start+" · "+loc.label+" · "+loc.feet+" ft through "+f.through);
      }
    }
    r.room="Fits measured rows";
    r.usable=true;
  }
  const base=recipe(source[0],data.crops);
  const duration=base.harvestDays!;
  if (!base.days || base.days-7*indoor>730 || base.days<=7*indoor) {plan.room="Check growing time"; return;}
  const full=sowings(plan.first,plan.unit,plan.target,plan.weeks,base);
  if (full.some(conflict)) plan.room="An existing or proposed sowing overlaps this crop";
  else {
    const fits=fit(full,duration);
    if (usable(fits)) {reserve(plan,fits);return;}
    plan.room="Insufficient free space for the complete run";
  }

  // Preserve consecutive deliveries first. Among equally long runs choose
  // the largest supported weekly amount, then the earliest start. Work in
  // whole feet and re-apply the exact calendar sizing rule before proposing.
  let best:{option:Rotation;fits:Fit}|undefined;
  for (let offset=0;offset<=source.length-2;offset++) {
    const first=addDays(plan.first,7*offset);
    const row=source[offset];
    const r=recipe(row,data.crops);
    if (!r.rate || r.days!==base.days || r.harvestDays!==duration) continue;
    let weeks=source.length-offset;
    const requested=sowings(first,plan.unit,plan.target,weeks,r);
    if (!requested.length || conflict(requested[0])) continue;
    const minimum=fit(requested.map(s=>({...s,amount:1})),duration);
    const stop=minimum.findIndex((f,i)=>!!f.left || conflict(f) || i>=MAX_PLANTING_BATCH);
    if (stop>=0) weeks=Math.floor(stop*duration/7);
    if (weeks<2 || weeks<(best?.option.weeks??0)) continue;
    const portion=requested.slice(0,Math.ceil(weeks*7/duration));
    let low=0,high=Math.min(requested[0].amount,space.rows.reduce((n,s)=>n+Math.floor(s.feet),0));
    while (low<high) {
      const mid=Math.ceil((low+high)/2);
      if (usable(fit(portion.map(s=>({...s,amount:mid})),duration))) low=mid;
      else high=mid-1;
    }
    const target=Math.min(plan.target,Math.floor(low*r.rate*7/duration*1000+1e-7)/1000);
    if (!target || (best && weeks===best.option.weeks && target<=best.option.target)) continue;
    const runs=sowings(first,plan.unit,target,weeks,r);
    const fits=fit(runs,duration);
    if (!usable(fits) || runs.some(conflict)) continue;
    best={fits,option:{...plan,first,week:row.week,weeks,target,sow:runs[0].sow,
      runs:runs.length,feet:runs.reduce((sum,s)=>sum+s.amount,0),holds:[],
      dates:datesFor(runs,duration,indoor),extension:extendedHarvest(first,weeks,duration)}};
  }
  if(best) {
    reserve(best.option,best.fits);
    plan.alternative=best.option;
  }
}
