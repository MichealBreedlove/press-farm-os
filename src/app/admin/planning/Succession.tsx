import { useState } from "react";
import type { Balance, PlanningData, sowings } from "@/lib/planning/plan";
import { fitRuns, traySpace } from "@/lib/planning/succession";
import ReviewSowing from "./ScheduleReview";
import { daysBetween } from "@/lib/forecasting/dates";
import { control, day, qty } from "./format";

type Props = {
  data:PlanningData; row:Balance; runs:ReturnType<typeof sowings>; trays:boolean; duration:number;
  weeks:number; target:number; rate:number; estimates:boolean; trial:boolean;
};

export default function Succession({ data,row,runs,trays,duration,weeks,target,rate,estimates,trial }:Props) {
  const [capacity,setCapacity] = useState("");
  const [approved,setApproved] = useState(false);
  const available = /^\d{1,5}$/.test(capacity) ? Number(capacity) : 0;
  const saved = !!data.succession?.rows.length;
  const manual = trays || !saved;
  const peak = trays ? traySpace(data.today,runs) : 0;
  const space = !saved && available ? {
    rows:[{label:"Checked in person",feet:available,holds:[]}],unresolved:0,yields:[],
  } : data.succession;
  const fit = trays ? [] : fitRuns(data.today,runs,duration,space);
  const ready = trays ? available >= peak : fit.every(r=>!r.left);
  const outside = !!row.item.seasonal_months?.length &&
    runs.some(r=>!row.item.seasonal_months!.includes(Number(r.harvest.slice(5,7))));
  const pack = row.unit.toUpperCase();
  const method = trays ? "trays" : "row ft";
  const placements = (i:number) => fit[i].locations.map(l=>l.label+" · "+l.feet+" ft").join(", ");
  const draft = [
    "PRESS Farm · Manager-reviewed sowing draft · "+data.today,
    row.item.name+" · "+target+" "+pack+" per week for "+weeks+" weeks",
    "Assumed yield "+rate+" "+pack+" per "+(trays ? "tray" : "row foot"),
    (estimates ? "Includes estimated demand" : "Confirmed orders view")+(trial ? " · Trial quantities in use" : ""),
    "Verify kitchen dates and record approved plantings in the calendar. This draft reserves no space.",
    ...runs.map((r,i)=>"Sow "+r.sow+" · "+r.amount+" "+method+" · First harvest "+r.harvest+
      (trays ? "" : " · Through "+fit[i].through+" · "+placements(i))),
  ].join("\n");
  return <section className="space-y-3 rounded-2xl border border-stone-200 p-4">
    <h3 className="text-lg font-bold">Check space for this plan</h3>
    {trays ? <p>Allow for at least <b>{peak} additional tray spaces</b> at once, including overlap before the first cut. Allow extra time for repeat cuts.</p> :
      saved ? <>
        <p>Suggestions use measured Yountville rows from sowing through the last pick. Existing crops hold their space until a recorded pull date. Check rotation and room for transplants.</p>
        {!!data.succession?.unresolved && <p className="font-semibold text-amber-900">{data.succession.unresolved} planting records need a location or row check. Verify these before using the suggested rows.</p>}
      </> : <p>No measured field layout available. Check space in person across the full growing period.</p>}
    {manual && <label className="block font-semibold">
      {trays ? "Additional tray spaces available" : "Available row feet for the entire plan"}
      <input type="number" inputMode="numeric" min={0} max={99999} step={1} className={control}
        placeholder="Enter a whole number" value={capacity} onChange={e=>{setCapacity(e.target.value);setApproved(false);}}/>
    </label>}
    {!trays && (!manual || available > 0) && <ol className="divide-y divide-stone-200">
      {fit.map((r,i)=><li className="py-2" key={r.sow}>
        <strong>Sow {day(r.sow)} · Hold through {day(r.through)}, {r.through.slice(0,4)}</strong>
        <p>{placements(i)}</p>
        {r.left > 0 && <p className="font-semibold text-amber-900">Need {qty(r.left)} more ft for this sowing. Try less or a later date.</p>}
      </li>)}
    </ol>}
    {trays && capacity && !ready && <p className="font-semibold text-amber-900">Need {peak-available} more spaces. Reduce the target or check another shelf.</p>}
    {outside && <p className="font-semibold text-amber-900">A harvest falls outside the usual months. Confirm conditions before proceeding.</p>}
    {runs[0].harvest !== row.by && <p className="font-semibold text-amber-900">The first harvest date differs from the original need on {day(row.by)}. Check with the kitchens.</p>}
    {weeks>1 && <p>This trial repeats your target. Check each week separately for changes and one-time events.</p>}
    {ready && <>
      <p>Check the crop, quantities, dates and space before approving a draft. Approval here only unlocks a copy for you. Nothing is scheduled, assigned or sent.</p>
      {!approved ? <button type="button" className="min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white"
        onClick={()=>setApproved(true)}>Approve draft for download</button> :
        <div className="flex flex-wrap gap-x-4">
          <a className="inline-flex min-h-11 items-center rounded-xl bg-farm-green-dark px-4 py-2 font-semibold text-white"
            download={"sowing-"+runs[0].sow+".txt"} href={"data:text/plain;charset=utf-8,"+encodeURIComponent(draft)}>Download sowing draft</a>
          <button type="button" className="min-h-11 underline" onClick={()=>setApproved(false)}>Undo approval</button>
        </div>}
      <ReviewSowing key={capacity} row={row} trays={trays}
        example={(data as PlanningData & {demo?:boolean}).demo ? data : undefined} draft={{
        today:data.today,itemId:row.item.id,unit:row.unit,first:runs[0].harvest,weeks,target,rate,duration,
        days:daysBetween(runs[0].sow,runs[0].harvest),capacity:available,estimates,trial,
      }}/>
    </>}
  </section>;
}
