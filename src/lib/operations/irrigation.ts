import {addDays} from "@/lib/forecasting/dates";
import {flags,type Outlook} from "./weather";

export const sites = {
  farm:"Yountville field",press:"St. Helena outdoor beds",greenhouse:"Greenhouse",
} as const;
export type Site=keyof typeof sites;
export type Zone={name:string;site:Site;coefficient:number|null;rate:number|null;efficiency:number|null};
export type Moisture="unchecked"|"dry"|"moist"|"wet";
export const zoneKey="irrigation_zones_v1";
export const maxZones=60;
export const blankZone:Zone={name:"",site:"farm",coefficient:null,rate:null,efficiency:null};

export function validZone(v:unknown):v is Zone {
  const z=v as Zone;
  const valid=(n:unknown,high:number)=>n===null || (typeof n==="number" && Number.isFinite(n) && n>0 && n<=high);
  return !!z && typeof z.name==="string" && !!z.name.trim() && z.name===z.name.trim() &&
    z.name.length<=70 && !/[\u0000-\u001f]/.test(z.name) && typeof z.site==="string" &&
    Object.hasOwn(sites,z.site) && valid(z.coefficient,3) && valid(z.rate,100) && valid(z.efficiency,100) &&
    (z.site!=="greenhouse" || (z.coefficient===null && z.rate===null && z.efficiency===null));
}
export function zones(value:unknown):Zone[]|null {
  if(!Array.isArray(value) || value.length>maxZones || !value.every(validZone))return null;
  if(new Set(value.map(z=>z.name.toLowerCase())).size!==value.length)return null;
  return value.map(({name,site,coefficient,rate,efficiency})=>({name,site,coefficient,rate,efficiency}));
}

export function forecastFor(today:string,weather:Outlook[],zone:Zone) {
  const town=zone.site==="farm"?"Yountville":"St. Helena";
  const outlook=weather.find(w=>w.town===town);
  return Array.from({length:3},(_,i)=>{
    const date=addDays(today,i);
    const day=outlook?.days.find(d=>d.day===date);
    const et=day?.referenceInches;
    const demand=zone.site!=="greenhouse" && zone.coefficient && et!==undefined && Number.isFinite(et) && et>=0 ?
      et*zone.coefficient : null;
    return {date,day,demand};
  });
}

/** A same-day replacement estimate for calibrated outdoor zones only. Forecast
 * rain is a reason to recheck. Only measured effective water reduces demand. */
export function irrigation(today:string,weather:Outlook[],zone:Zone,moisture:Moisture,received:number|null) {
  const days=forecastFor(today,weather,zone);
  const {day,demand}=days[0];
  const hold=(message:string)=>({days,message,minutes:null,remaining:null});
  if(zone.site==="greenhouse")return hold("Check tray moisture and indoor temperature by shelf. Outdoor rain and water loss do not describe a covered crop.");
  if(!day)return hold("Today’s forecast is missing. Inspect the root zone and check the local weather.");
  if(moisture==="wet" || moisture==="moist")return hold("Hold watering for now. Recheck the root zone before the next cycle.");
  if(moisture!=="dry")return hold("Check moisture at root depth before deciding when to water.");
  if(flags(day).includes("cold"))return hold("Check for frost and confirm conditions in person before irrigation.");
  if(day.rain>=0.25)return hold("Rain is forecast. Recheck the bed and measured rainfall before deciding on a cycle.");
  if(!validZone(zone) || demand===null || !zone.rate || !zone.efficiency)
    return hold("Confirm the zone, crop coefficient, measured application rate, efficiency and reference ET before estimating minutes.");
  if(received===null || !Number.isFinite(received) || received<0 || received>100)
    return hold("Enter the effective water already received today, including irrigation. Enter 0 only if none reached the roots.");
  const remaining=Math.max(0,demand-received);
  const raw=60*remaining/(zone.rate*(zone.efficiency/100));
  if(!Number.isFinite(raw) || raw>1440)return hold("Check the measurements. The estimate exceeds a full day.");
  if(raw<1e-7)return hold("Today’s estimated loss is covered. Check for deeper dryness before adding water.");
  return {days,remaining,minutes:Math.ceil(raw-1e-7),
    message:"Estimated time to replace today’s remaining loss. Check infiltration and moisture during watering."};
}
