"use client";

import SeasonCosts from "./SeasonCosts";
import { useMemo,useState } from "react";
import { blockPlan,blocksCsv,trialDimensions,type Dimensions,type MappedPlan } from "@/lib/farm-plan/blocks";
import { fmt } from "@/lib/farm-plan/answers";
import type { Scenario } from "@/lib/farm-plan/capacity";
import { card,control,button } from "./style";

function FieldSketch({plan,active,notes}:{plan:MappedPlan;active:string;notes:Record<string,string>}) {
  return <svg className="h-64 w-full rounded-xl bg-stone-50 p-2 sm:h-80" viewBox={"0 0 "+plan.width+" "+plan.depth}
    role="img" aria-label={"Trial parcel with "+plan.blocks.length+" blocks. "+active+" is highlighted."}>
    <rect width={plan.width} height={plan.depth} fill="#eee7d5"/>
    {plan.blocks.map(b=><rect key={b.id} x={b.x} y={b.y} width={b.width} height={b.length}
      fill={b.id===active?"#bd520f":notes[b.id]?.trim()?"#164f3d":"#80a58b"}
      stroke="white" strokeWidth={0.7} vectorEffect="non-scaling-stroke">
      <title>{b.id} · {b.rows} rows{notes[b.id]?" · "+notes[b.id]:""}</title>
    </rect>)}
  </svg>;
}

function BlockDetails({plan}:{plan:MappedPlan}) {
  const [selected,setSelected]=useState(0);
  const [notes,setNotes]=useState<Record<string,string>>({});
  const active=plan.blocks[selected]??plan.blocks[0];
  const csv=useMemo(()=>blocksCsv(plan,notes),[plan,notes]);
  return <>
    <p className="font-semibold text-farm-green-dark">{fmt(plan.width)} × {fmt(plan.depth)} ft · {plan.blocks.length} blocks · {fmt(plan.rows)} mapped rows</p>
    <p>{fmt(plan.feet)} ft of rows · {fmt(plan.usable)}% in beds and paths · {fmt(plan.hours)} h/week at the trial labor rate</p>
    {plan.rowLimit>plan.rows && <p className="rounded-xl bg-amber-50 p-3 text-amber-950">Field shape and clearances leave room for {fmt(plan.rowLimit-plan.rows)} fewer rows than the area estimate.</p>}
    <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
      <div className="min-w-0">
        <FieldSketch plan={plan} active={active.id} notes={notes}/>
        <p className="mt-1 text-xs">Orange marks the selected block. Dark green marks a block with a note. Unused ground and lanes are cream.</p>
      </div>
      <div className="min-w-0 space-y-3">
        <label className="block font-semibold">Trial block
          <select aria-label="Trial block" value={selected} className={control} onChange={e=>setSelected(Number(e.target.value))}>
            {plan.blocks.map((b,i)=><option key={b.id} value={i}>{b.id} · {b.rows} rows{notes[b.id]?.trim()?" · noted":""}</option>)}
          </select></label>
        <p className="rounded-xl bg-farm-green-light p-3"><b>{active.id} · {fmt(active.rows*active.length)} row ft</b>
          <span className="block">{fmt(active.width)} ft wide × {fmt(active.length)} ft long</span>
          <span className="block">Start {fmt(active.x)} ft from the left and {fmt(active.y)} ft from the top.</span></p>
        <label className="block">Trial crop or note<input className={control} maxLength={100}
          value={notes[active.id]??""} onChange={e=>setNotes({...notes,[active.id]:e.target.value})}/></label>
        <p className="text-xs">Notes stay in this sketch. Export before resizing the layout, switching sections or leaving.</p>
        <a className={button+" inline-flex items-center"} download="trial-field-blocks.csv"
          href={"data:text/csv;charset=utf-8,"+encodeURIComponent(csv)}>Download block plan</a>
      </div>
    </div>
  </>;
}

export default function BlockMap({scenario,unit,crop,validScenario=true}:{scenario:Scenario;unit:string;crop:string;validScenario?:boolean}) {
  const [dimensions,setDimensions]=useState(trialDimensions);
  const {plan,error}=useMemo(()=>blockPlan(scenario,dimensions),[scenario,dimensions]);
  const fields:[keyof Dimensions,string][]=[["width","Parcel width (ft)"],["headland","Clearance at each end (ft)"],
    ["lane","Lane between blocks (ft)"],["group","Rows per block"]];
  return <><section className={card} aria-label="Trial block map">
    <h2 className="font-display text-xl">Trial block map</h2>
    <p>Lay out a rectangular parcel using the proposed acreage, row length and bed spacing above. Depth follows from the width. The usable percentage caps the total rows. This sketch never changes the measured field.</p>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{fields.map(([key,title])=>
      <label key={key} className="flex min-w-0 flex-col justify-between">{title}
        <input type="number" className={control} min={key==="width"||key==="group"?1:0} step={key==="group"?1:"any"}
          inputMode={key==="group"?"numeric":"decimal"} value={Number.isFinite(dimensions[key])?dimensions[key]:""}
          onChange={e=>setDimensions({...dimensions,[key]:e.target.valueAsNumber})}/>
      </label>)}</div>
    {plan?<BlockDetails key={JSON.stringify([scenario.acres,scenario.usable,scenario.length,scenario.pitch,dimensions])} plan={plan}/>:
      validScenario ? <p className="font-semibold text-amber-950" role="alert">{error}</p> :
      <p>Correct the acreage and row inputs above to update the map.</p>}
    <button type="button" className="min-h-11 font-semibold text-farm-green-dark underline" onClick={()=>setDimensions(trialDimensions)}>Reset block spacing</button>
  </section>
    <SeasonCosts layoutReady={validScenario && !!plan} scenario={scenario} dimensions={dimensions} unit={unit} crop={crop}/>
  </>;
}
