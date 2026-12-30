"use client";

import { useState } from "react";
import type { Scenario } from "@/lib/farm-plan/capacity";
import type { Dimensions } from "@/lib/farm-plan/blocks";
import { inputs,metrics,sampleCosts,seasonCsv,seasonModel,type Season } from "@/lib/farm-plan/season-model";
import { fmt } from "@/lib/farm-plan/answers";
import { button,card,control } from "./style";

const usd=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const quiet="min-h-11 rounded-xl border border-stone-300 bg-white px-3 font-semibold text-farm-green-dark";
const number=(v:number|null)=>v===null?"—":fmt(v);
const money=(v:number|null)=>v===null?"—":usd.format(v);

function Comparison({now,pin}:{now:Season;pin:Season|null}) {
  const sites=[{label:"Current estimate",site:now.current,unit:now.unit},{label:"Mapped trial",site:now.mapped,unit:now.unit}];
  if (pin) sites.push({label:"Pinned trial",site:pin.mapped,unit:pin.unit});
  return <div className="space-y-2">
    {pin && <div className="rounded-xl bg-stone-100 p-3">
      <p className="font-bold">Pinned trial · {pin.scenario.acres} acres · {pin.crop} ({pin.unit})</p>
      <p>Change in seasonal cost · {usd.format(now.mapped.cost-pin.mapped.cost)}</p>
      <p>Change in weekly hours · {fmt(now.mapped.hours-pin.mapped.hours)}</p>
      <details><summary className="cursor-pointer py-3 font-semibold">Pinned assumptions</summary>
        <p>{pin.scenario.usable}% ceiling · {pin.scenario.pitch} ft bed and path · {pin.scenario.length} ft rows · {pin.scenario.cycles} cycles</p>
        <p>{pin.dimensions.width} ft wide · {pin.dimensions.headland} ft ends · {pin.dimensions.lane} ft lanes · {pin.dimensions.group} rows/block</p>
        <p>{pin.scenario.hoursPer100} h/100 ft/week · {pin.scenario.workWeek} h/worker/week · {number(pin.scenario.rate)} {pin.unit}/ft/cycle</p>
        {inputs.map(([key,label])=><p key={key}>{label} · {fmt(pin.costs[key])}</p>)}
      </details>
    </div>}
    <p className="text-xs">Current uses the area estimate above. The mapped trial uses the rows that fit the proposed parcel. Harvest amounts use the unit printed in each heading.</p>
    <table className="w-full table-fixed text-right text-xs tabular-nums [overflow-wrap:anywhere] sm:text-sm">
      <caption className="sr-only">Season comparison</caption>
      <thead><tr><th scope="col" className="w-[31%] text-left">Season</th>
        {sites.map(s=><th key={s.label} scope="col" className="p-1">{s.label}<span className="block">({s.unit})</span></th>)}
      </tr></thead>
      <tbody>{metrics.map(([key,title])=><tr key={key} className={"border-t border-stone-200 "+(key==="cost"||key==="packed"?"bg-farm-green-light font-bold":"")}>
        <th scope="row" className="py-2 text-left font-medium">{title}</th>
        {sites.map(s=><td key={s.label} className="p-1">{title.includes("$")?money(s.site[key]):number(s.site[key])}</td>)}
      </tr>)}</tbody>
    </table>
    <p className="text-xs">A dash means the yield was left blank or there are no marketable units to divide costs by.</p>
  </div>;
}

export default function SeasonCosts({scenario,dimensions,unit,crop,layoutReady=true}:{scenario:Scenario;dimensions:Dimensions;unit:string;crop:string;layoutReady?:boolean}) {
  const [costs,setCosts]=useState(sampleCosts);
  const [pin,setPin]=useState<Season|null>(null);
  const now=layoutReady ? seasonModel(scenario,dimensions,costs,unit,crop) : null;
  const site=now?.mapped;
  return <section className={card} aria-label="Season budget">
    <h2 className="font-display text-xl">Season budget</h2>
    <p>Trial inputs for the full growing season. Staffing and water use repeat each week. Harvest and supplies scale with crop cycles. The model assumes one crop throughout.</p>
    <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
      {inputs.map(([key,label,min,max,whole])=><label key={key} className="flex min-w-0 flex-col justify-between">{label}
        <input type="number" className={control} min={min} max={max} step={whole?1:"any"} inputMode={whole?"numeric":"decimal"}
          value={Number.isFinite(costs[key])?costs[key]:""} onChange={e=>setCosts({...costs,[key]:e.target.valueAsNumber})}/>
      </label>)}
    </div>
    <button type="button" className={quiet} onClick={()=>setCosts(sampleCosts)}>Reset budget inputs</button>
    {now && site ? <>
      <div className="space-y-2 rounded-xl bg-farm-green-dark p-4 text-white" aria-live="polite">
        <p className="text-xs uppercase tracking-widest">Mapped trial · {fmt(site.feet)} row ft</p>
        <p className="font-display text-3xl">{usd.format(site.cost)}</p>
        <p>{site.staff} workers · {fmt(site.gallons)} gal/week · {fmt(site.pumping)} irrigation hours/week</p>
        <p>{site.packed===null?"Enter a trial yield or choose a crop above.":fmt(site.packed)+" "+unit+" marketable · "+crop}</p>
      </div>
      {(site.short>0.001 || site.waterShort>0.001) && <div role="status" className="rounded-xl bg-amber-50 p-3 font-semibold text-amber-950">
        {site.short>0.001 && <p>Crew shortfall · {fmt(site.short)} hours/week · {site.staff-costs.staff} more workers at {scenario.workWeek} h/week.</p>}
        {site.waterShort>0.001 && <p>Irrigation shortfall · {fmt(site.waterShort)} more pump hours/week.</p>}
        <p>Full output assumes these limits are resolved.</p>
      </div>}
      <p className="text-xs">The budget covers hours required, water, crop supplies and fixed costs. Flow is for the entire system. Starting values are examples. Pin a trial before editing to compare it here. Export before switching sections or leaving.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={()=>setPin(now)}>{pin?"Replace pinned trial":"Pin trial"}</button>
        {pin && <button type="button" className={quiet} onClick={()=>setPin(null)}>Clear comparison</button>}
        <a className={quiet+" inline-flex items-center"} download="season-budget.csv"
          href={"data:text/csv;charset=utf-8,"+encodeURIComponent(seasonCsv(now,pin))}>Download season budget</a>
      </div>
      <Comparison now={now} pin={pin}/>
    </> : !layoutReady ? <p>Correct the trial inputs above to update the budget.</p> :
      <p role="alert">Check the budget inputs. Enter whole growing weeks (1–52), whole workers, a loss of 0–100%, positive flow, weekly hours up to 168 and nonnegative rates.</p>}
  </section>;
}
