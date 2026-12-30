import { csvCell } from "@/lib/planting-calendar/view";
import { blockPlan, type Dimensions } from "./blocks";
import { expansion,type Scenario } from "./capacity";

export const inputs=[
  ["weeks","Growing weeks",1,52,true],
  ["staff","Available workers",0,10000,true],
  ["wage","Labor ($/hour)",0,10000,false],
  ["loss","Unmarketable crop (%)",0,100,false],
  ["water","Gallons/100 ft/week",0,100000,false],
  ["flow","System flow (gal/min)",0.01,100000,false],
  ["pumpHours","Irrigation hours available/week",0,168,false],
  ["waterPrice","Water ($/1,000 gal)",0,10000,false],
  ["supplies","Supplies ($/100 ft/cycle)",0,100000,false],
  ["fixed","Fixed costs ($/season)",0,100000000,false],
] as const;
export type Costs=Record<typeof inputs[number][0],number>;
export const sampleCosts:Costs={weeks:26,staff:8,wage:22,loss:10,water:100,flow:15,pumpHours:40,waterPrice:4,supplies:20,fixed:1000};

export function seasonModel(s:Scenario,d:Dimensions,c:Costs,unit:string,crop:string) {
  const {plan}=blockPlan(s,d);
  const area=expansion(s);
  if (!plan || !area || s.workWeek<0.01 || inputs.some(([key,,min,max,whole])=>
    !Number.isFinite(c[key]) || c[key]<min || c[key]>max || (whole&&!Number.isInteger(c[key])))) return null;
  function run(rows:number,feet:number) {
    const hours=feet/100*s.hoursPer100;
    const staff=hours>0?Math.max(1,Math.ceil(hours/s.workWeek-1e-9)):0;
    const short=Math.max(0,hours-c.staff*s.workWeek);
    const gallons=feet/100*c.water;
    const pumping=gallons/c.flow/60;
    const labor=hours*c.weeks*c.wage;
    const irrigation=gallons*c.weeks*c.waterPrice/1000;
    const materials=feet/100*c.supplies*s.cycles;
    const cost=labor+irrigation+materials+c.fixed;
    const production=s.rate===null?null:feet*s.rate*s.cycles;
    const packed=production===null?null:production*(100-c.loss)/100;
    return {rows,feet,hours,staff,short,gallons,pumping,waterShort:Math.max(0,pumping-c.pumpHours),
      seasonWater:gallons*c.weeks,labor,irrigation,materials,cost,production,packed,perUnit:packed?cost/packed:null};
  }
  const mapped=run(plan.rows,plan.feet);
  if (Object.values(mapped).some(n=>n!==null&&!Number.isFinite(n))) return null;
  return {scenario:{...s},dimensions:{...d},costs:{...c},unit,crop,
    current:run(area.before.rows,area.before.feet),mapped,areaLimit:area.after.rows};
}

export type Season=NonNullable<ReturnType<typeof seasonModel>>;
export const metrics=[
  ["rows","Complete rows"],["feet","Row ft"],["hours","Crew hours/week"],
  ["staff","Workers required"],["short","Crew hours short/week"],
  ["production","Gross harvest"],["packed","Marketable harvest"],
  ["gallons","Gallons/week"],["pumping","Irrigation hours/week"],["waterShort","Irrigation hours short/week"],
  ["seasonWater","Gallons/season"],["labor","Labor ($)"],["irrigation","Water ($)"],
  ["materials","Supplies ($)"],["cost","Total cost ($)"],["perUnit","Cost per unit ($)"],
] as const;

export function seasonCsv(now:Season,pin:Season|null) {
  const headings=["Basis","Crop","Unit","Acres","Bed + path (%)","Bed + path (ft)","Row length (ft)","Cycles",
    "Units per ft per cycle","Crew h/100 ft/week","Hours per worker/week","Width (ft)","End clearance (ft)","Lane (ft)","Rows per block",
    ...inputs.map(([,name])=>name),...metrics.map(([,name])=>name)];
  function line(title:string,s:Season,current=false) {
    const {scenario:a,dimensions:d,unit,crop}=s;
    const site=current?s.current:s.mapped;
    return [title,crop.trim(),unit.trim(),current?a.current:a.acres,a.usable,a.pitch,a.length,a.cycles,a.rate,
      a.hoursPer100,a.workWeek,...(current?[null,null,null,null]:[d.width,d.headland,d.lane,d.group]),
      ...inputs.map(([k])=>s.costs[k]),...metrics.map(([k])=>site[k])];
  }
  const rows=[headings,line("Current area estimate",now,true),line("Mapped trial",now)];
  if (pin) rows.push(line("Pinned trial",pin));
  return rows.map(r=>r.map(x=>csvCell(typeof x==="number"?Number(x.toFixed(6)):x)).join(",")).join("\r\n");
}
