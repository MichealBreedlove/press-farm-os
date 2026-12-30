"use client";

import {useEffect,useState} from "react";
import {CloudRain,Droplets,Sun} from "lucide-react";
import {todayPacific} from "@/lib/utils";
import {irrigation,blankZone,maxZones,sites,zones,type Zone,type Site,type Moisture} from "@/lib/operations/irrigation";
import {flags,weatherAdvice,type Outlook} from "@/lib/operations/weather";

const input="mt-1 block w-full min-w-0 min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base font-normal text-stone-900";
const button="min-h-11 rounded-xl bg-farm-green-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const card="min-w-0 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 sm:p-5";
const n=(s:string)=>!s.trim()?null:/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim())?Number(s):NaN;
const inches=(v:number)=>v.toFixed(2)+" in";
const entry=(z:Zone)=>({name:z.name,site:z.site,coefficient:String(z.coefficient??""),rate:String(z.rate??""),efficiency:String(z.efficiency??"")});
const specs=[["coefficient","Crop coefficient (Kc)"],["rate","Measured rate (in/hr)"],["efficiency","Application efficiency (%)"]] as const;

export default function WaterPlan({today,weather,initial,practice=false}:{
  today:string;weather:Outlook[];initial:Zone[]|null;practice?:boolean;
}) {
  const [saved,setSaved]=useState(initial);
  const [index,setIndex]=useState(0);
  const [form,setForm]=useState(()=>entry(initial?.[0]??blankZone));
  const [moisture,setMoisture]=useState<Moisture>("unchecked");
  const [water,setWater]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [expired,setExpired]=useState(false);
  useEffect(()=>{
    if(practice)return;
    const refresh=()=>setExpired(todayPacific()!==today);
    refresh();
    const timer=setInterval(refresh,60000);
    return ()=>clearInterval(timer);
  },[today,practice]);
  const indoor=form.site==="greenhouse";
  const zone:Zone={name:form.name.trim(),site:form.site,coefficient:indoor?null:n(form.coefficient),
    rate:indoor?null:n(form.rate),efficiency:indoor?null:n(form.efficiency)};
  const all=[...(saved??[])];
  all[index]=zone;
  const valid=zones(all);
  const dirty=JSON.stringify(form)!==JSON.stringify(entry(saved?.[index]??blankZone));
  const advice=irrigation(today,expired?[]:weather,zone,moisture,n(water));
  function reset(i:number) {
    setIndex(i); setForm(entry(saved?.[i]??blankZone));
    setMoisture("unchecked");setWater("");setMessage("");
  }
  async function save() {
    if(!valid || busy || !dirty)return;
    setBusy(true);setMessage("");
    try{
      if(!practice){
        const res=await fetch("/api/admin/operations/irrigation",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({before:saved,next:valid})});
        const data=await res.json();
        if(!res.ok || JSON.stringify(data.zones)!==JSON.stringify(valid)) {
          setMessage(data.error||"Could not verify these zones. Reload before retrying.");return;
        }
      }
      setSaved(valid);setForm(entry(valid[index]));
      setMessage(practice?"Practice zone updated. Reload to reset.":"Zone settings saved.");
    }catch{setMessage("Could not verify these zones. Reload before retrying.");}
    finally{setBusy(false);}
  }
  return <div className="space-y-4 text-sm text-stone-900 [overflow-wrap:anywhere]">
    <header className="rounded-3xl bg-farm-green-dark p-5 text-white">
      <div className="flex items-center gap-2 font-medium"><Droplets size={18} aria-hidden/> Water planning · {today} Pacific</div>
      <h1 className="mt-2 font-display text-3xl">Irrigation check</h1>
      <p className="mt-2">Check each zone before the next cycle. You control the valves and timer.</p>
    </header>
    <section className={card} aria-label="Zone settings">
      <h2 className="font-display text-xl">Watering zone</h2>
      {practice&&<p className="font-semibold text-amber-900">Practice only · Changes reset on reload.</p>}
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={busy}>
        <label className="min-w-0 font-semibold">Select a zone
          <select className={input} value={index} disabled={dirty} onChange={e=>reset(Number(e.target.value))}>
            {saved?.map((z,i)=><option key={i} value={i}>{z.name}</option>)}
            {(saved?.length??0)<maxZones&&<option value={saved?.length??0}>New zone</option>}
          </select></label>
        <label className="min-w-0 font-semibold">Site
          <select className={input} value={form.site} onChange={e=>{
            setForm({...form,site:e.target.value as Site});setMoisture("unchecked");setWater("");setMessage("");
          }}>{Object.entries(sites).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <label className="min-w-0 font-semibold">Zone name
          <input className={input} value={form.name} maxLength={70} placeholder="Crop and area" onChange={e=>{setMessage("");setForm({...form,name:e.target.value});setMoisture("unchecked");setWater("");}}/></label>
        {!indoor&&specs.map(([key,label])=><label key={key} className="min-w-0 font-semibold">{label}
          <input className={input} inputMode="decimal" placeholder="Unknown" value={form[key]}
            onChange={e=>{setMessage("");setForm({...form,[key]:e.target.value});}}/></label>)}
      </fieldset>
      {!indoor&&<p>Use a coefficient for the current crop stage and a measured rate across the irrigated area. Leave unknowns blank. Estimates require all three numbers.</p>}
      {dirty&&!valid&&<p role="alert" className="text-amber-900">Enter a unique name. Use positive values up to 3 for Kc, 100 in/hr for rate and 100% for efficiency.</p>}
      {dirty&&<div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} disabled={busy||!valid} onClick={save}>
          {busy?"Saving…":practice?"Try zone settings":"Save zone settings"}</button>
        <button type="button" className="min-h-11 font-semibold underline" disabled={busy} onClick={()=>reset(saved?.[index]?index:0)}>Discard changes</button>
        <p>Save or discard changes to switch zones.</p>
      </div>}
      {message&&<p role="status">{message}</p>}
    </section>
    <section className={card} aria-label="Watering decision">
      <h2 className="font-display text-xl">Before you water</h2>
      {expired&&<p role="alert">A new farm day has started. Reload for a current forecast.</p>}
      {!indoor&&<div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 font-semibold">Root-zone moisture
          <select className={input} value={moisture} onChange={e=>setMoisture(e.target.value as Moisture)}>
            <option value="unchecked">Check in person</option><option value="dry">Dry</option>
            <option value="moist">Moist</option><option value="wet">Wet</option>
          </select></label>
        <label className="min-w-0 font-semibold">Water reaching roots today (in)
          <input inputMode="decimal" className={input} placeholder="Rain + irrigation" value={water} onChange={e=>setWater(e.target.value)}/></label>
      </div>}
      <div aria-live="polite" className="space-y-1 rounded-xl bg-farm-cream p-4 text-farm-green-dark">
        {valid && advice.minutes!==null&&<strong className="block text-xl">{advice.minutes} min · {inches(advice.remaining!)} remaining</strong>}
        <p>{!valid&&advice.minutes!==null?"Check the zone settings above.":advice.message}</p>
        {!indoor&&<p className="text-xs">Only zone settings are saved. Recheck today’s moisture and water after switching zones.</p>}
      </div>
    </section>
    <section className={card} aria-label="Three-day forecast">
      <h2 className="font-display text-xl">{form.site==="farm"?"Yountville":"St. Helena"} · Outdoors</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {advice.days.map(({date,day,demand})=><article key={date} className="min-w-0 space-y-2 rounded-xl bg-stone-50 p-3">
          <h3 className="font-semibold">{date===today?"Today":date}</h3>
          {day?<>
            <p className="flex gap-2"><Sun size={17} aria-hidden/>{day.low}° – {day.high}°F</p>
            <p className="flex gap-2"><CloudRain size={17} aria-hidden/>{inches(day.rain)} forecast</p>
            {!indoor&&<p>Reference ET · {day.referenceInches===undefined?"Unknown":inches(day.referenceInches)}</p>}
            {!indoor&&<p className="font-semibold">Crop demand · {valid&&demand!==null?inches(demand):"Unknown"}</p>}
            {flags(day).map(f=><p key={f} className="font-medium text-amber-900">{weatherAdvice[f].title}</p>)}
          </>:<p>Forecast unavailable</p>}
        </article>)}
      </div>
      <p>Outdoor crop demand equals reference evapotranspiration (ET) times Kc. Only water already received is credited. Forecast rain stays separate.</p>
      <div className="flex flex-wrap gap-x-5 font-semibold text-farm-green-dark">
        <a href="https://open-meteo.com/en/docs" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">Weather by Open-Meteo</a>
        <a href="https://ucanr.edu/blog/topics-subtropics/article/irrigation-scheduling" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">UC irrigation guidance</a>
      </div>
    </section>
  </div>;
}
