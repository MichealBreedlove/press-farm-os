import BlockMap from "./BlockMap";
import {example,type Scenario,type expansion} from "@/lib/farm-plan/capacity";
import type {CropRate} from "@/lib/farm-plan/outlook";
import {fmt} from "@/lib/farm-plan/answers";
import {card,control,button} from "./style";

export default function Expansion({value,setValue,crop,setCrop,unit,setUnit,rates,result}:{
  value:Scenario;setValue:(next:Scenario)=>void;crop:string;setCrop:(v:string)=>void;
  unit:string;setUnit:(v:string)=>void;rates:CropRate[];result:ReturnType<typeof expansion>;
}){
  const selected=crop!==""?rates[Number(crop)]:null;
  const pack=selected?.unit??unit;
  const fields=[
    ["current","Current acres"],["acres","Proposed acres"],["usable","Area in beds (%)"],
    ["pitch","Bed + path width (ft)"],["length","Row length (ft)"],["cycles","Crop cycles per season"],
    ["hoursPer100","Weekly hours per 100 ft"],["workWeek","Hours per worker/week"],
  ] as const;
  return <>
    <section className={card}>
      <h2 className="font-display text-xl">From half an acre to five</h2>
      <p>Compare two area estimates with the same crop and spacing. Below, the block map and season budget account for parcel shape, lanes and end clearances. These are editable trial inputs. They never change the field map or create jobs.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {fields.map(([key,label])=><label key={key} className="flex min-w-0 flex-col justify-between">{label}
          <input type="number" inputMode="decimal" step="any" min="0" className={control} value={Number.isFinite(value[key])?value[key]:""}
            onChange={e=>setValue({...value,[key]:e.target.valueAsNumber})}/></label>)}
      </div>
      <label className="block">Yield per row foot
        <select className={control} value={crop} onChange={e=>setCrop(e.target.value)}>
          <option value="">Enter a trial yield</option>
          {rates.map((r,i)=><option key={i} value={i}>{r.name} · {r.rate} {r.unit.toUpperCase()}/ft · {r.source}</option>)}
        </select></label>
      {!selected&&<div className="grid grid-cols-2 gap-3">
        <label className="min-w-0">Units per ft per cycle<input type="number" step="any" min="0" className={control}
          value={value.rate??""} onChange={e=>setValue({...value,rate:e.target.value===""?null:e.target.valueAsNumber})}/></label>
        <label className="min-w-0">Unit<select value={unit} className={control} onChange={e=>{setUnit(e.target.value);setValue({...value,rate:null});}}>
          {["lb","bunches","LG","SM","EA","oz","kg"].map(u=><option key={u}>{u}</option>)}</select></label>
      </div>}
      <button className={button} onClick={()=>{setValue(example);setUnit("lb");setCrop("");}}>Reset example</button>
    </section>
    {!result?<p role="alert">Check the inputs. Enter positive values, up to 100% usable area, 1–52 whole cycles and a bed width of at least half a foot.</p>:
      <section aria-label="Capacity comparison" className="grid gap-3 sm:grid-cols-2">
        {[result.before,result.after].map((site,i)=><article className={card} key={i}>
          <h3 className="font-semibold text-farm-green-dark">{i?"Proposed":"Current"} · {site.acres} acres</h3>
          <p className="font-display text-3xl">{fmt(site.feet)} row ft</p>
          <p>{fmt(site.rows)} complete rows · {fmt(site.hours)} h/week</p>
          <p>{fmt(site.people)} workers at {value.workWeek} h/week</p>
          <p className="rounded-xl bg-farm-green-light p-3 font-semibold text-farm-green-dark">
            {site.output==null?"Enter a yield for seasonal output":fmt(site.output)+" "+pack+" per season"}</p>
        </article>)}
        <p className="sm:col-span-2">This area estimate rounds down to full rows. Check the actual shape, water, crop rotation, market demand and growing season before committing. Labor scales with planted feet.</p>
      </section>}
    <BlockMap validScenario={!!result} scenario={{...value,rate:selected?.rate??value.rate}} unit={pack} crop={selected?.name??"Trial yield"}/>
  </>;
}
