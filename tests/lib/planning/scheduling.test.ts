import { describe, expect, it, vi } from "vitest";
import { buildSchedule, parseSowing, type SowInput, type SowState } from "@/lib/planning/scheduling";

import { splitStarts } from "@/lib/planning/starts";
import { seedOrderList } from "@/lib/planting-calendar/seed-order";
import { preparationRows, preparationTotals, sowTarget } from "@/lib/planting-calendar/sowing-prep";
import { successionData } from "@/lib/planning/succession";

const id = "00000000-0000-4000-8000-000000000001";
const today = "2026-12-21";
const input: SowInput = {
  itemId:id, today, first:"2027-01-11", weeks:1, duration:7, days:21, target:10, rate:2, unit:"sm",
  method:"direct_seed", size:"full", variety:"", capacity:0, indoorWeeks:0, estimates:false, trial:false,
};
const state: SowState = {
  item:{ id, name:"Basil", category:"herbs_leaves", unit_type:"sm,lg", seasonal_months:[],
    standard_tasks:[{ id:"weed", title:"Weed", day:2, from:"transplant" }] },
  recipes:[], layout:JSON.stringify({ quadrants:{1:{rows:2,rowFeet:4}} }), fields:[], trayTasks:[], batches:[],
};
const ctx = { farmId:"farm", actor:"owner", person:"hand", id:() => crypto.randomUUID(), preview:false };

const counted:SowInput = {...input,method:"transplant",indoorWeeks:2,startsPerSowing:12};

describe("confirmed transplant counts", () => {
  it.each([0,-1,0.5,1_000_001,NaN,Infinity,"12",null,true])("rejects invalid plant count %s", startsPerSowing => {
    expect(() => parseSowing({...counted,startsPerSowing},today)).toThrow(/starts/);
  });
  it("never turns a count into a tray recipe or a direct sowing", () => {
    for (const method of ["trays","direct_seed"]) {
      expect(() => parseSowing({...counted,method,indoorWeeks:0},today)).toThrow(/transplants only/);
    }
    expect(parseSowing({...counted,startsPerSowing:1_000_000},today).startsPerSowing).toBe(1_000_000);
    const {plantings} = buildSchedule({...input,method:"transplant",indoorWeeks:2},state,ctx);
    expect(plantings.map(p=>[p.quantity,p.quantity_unit])).toEqual([[4,"row_ft"],[1,"row_ft"]]);
  });
  it("balances whole starts deterministically, rejects empty strips and never multiplies the target", () => {
    const split = (n:number,...feet:number[])=>splitStarts(n,feet.map(feet=>({feet})));
    expect(split(12,4,1)).toEqual([10,2]);
    expect(split(9,4,4)).toEqual([5,4]);
    expect(split(8,1.5,2.5)).toEqual([3,5]);
    expect(split(1,4,1)).toBeNull();
    expect(split(5,50,1)).toBeNull();
    expect(()=>buildSchedule({...counted,startsPerSowing:1},state,ctx)).toThrow(/without a start/);
    for (let n=10;n<150;n++) {
      const allocation=split(n,4,3,2,1)!;
      expect(allocation.reduce((a,b)=>a+b,0)).toBe(n);
      expect(allocation.every(q=>q>=1 && Number.isInteger(q))).toBe(true);
    }
  });
  it("keeps the approved field space and one count per sowing in the crew instructions and seed plan", () => {
    const plan=parseSowing({...counted,allocations:[1,11],plantings:[{}]},today);
    const {plantings,review,tasks}=buildSchedule(plan,state,ctx);
    expect(review.runs[0]).toMatchObject({amount:5,starts:12,rows:"Q1 · Row 1 · 4 ft · 10 starts, Q1 · Row 2 · 1 ft · 2 starts"});
    expect(plantings.map(p=>[p.quantity,p.quantity_unit,p.bed_feet])).toEqual([[10,"plants",4],[2,"plants",1]]);
    expect(tasks).toContainEqual(expect.objectContaining({type:"sow",location_place:"greenhouse",
      description:"How much: 10 plants. Transplant to Q1 · Row 1.",
      description_es:"Cuánto: 10 plantas. Destino del trasplante: Q1 · Hilera 1."}));
    expect(tasks).toContainEqual(expect.objectContaining({type:"transplant",location_rows:"2",
      description:"How much: 2 plants · 1 ft of each row."}));
    const layout=JSON.parse(state.layout!);
    expect(successionData(today,layout,plantings,[],new Set()).rows.map(r=>r.holds[0].feet)).toEqual([4,1]);
    const stock=(rate:number|null)=>seedOrderList(plantings,new Map([[id,{name:"Basil",seeds_per_cell:rate,seeds_per_row_ft:50}]]),
      [],layout,{start:today,end:"2027-02-01"});
    expect(stock(2)[0]).toMatchObject({seedsNeeded:24,toOrder:24});
    expect(stock(null)[0].toOrder).toBeNull();
    const prep=preparationRows(stock(null),today,"next");
    expect(preparationTotals(prep)).toEqual({starts:12,feet:0,logged:0,missing:0});
    expect(sowTarget(prep[0].sow)).toBe("10 starts · 4 row ft at transplant");
  });
  it("repeats the count for each sowing, even when different rows are available", () => {
    const {plantings,review}=buildSchedule({...counted,target:8,weeks:2},state,ctx);
    expect(review.runs.map(r=>r.starts)).toEqual([12,12]);
    expect(plantings.map(p=>[p.location_rows,p.quantity,p.bed_feet])).toEqual([["1",12,4],["2",12,4]]);
  });
});

describe("sowing review", () => {
  it("ignores arbitrary task bodies, farm IDs and requested locations", () => {
    expect(parseSowing({...input, farmId:"other", tasks:[{}], location_rows:"9"},today)).toEqual(input);
  });
  it.each([{today:"2026-12-20"}, {first:"2027-01-10"}, {first:"2027-02-30"}, {method:"transplant"},
    {rate:0}, {days:1.5}, {target:Infinity}, {weeks:13}, {capacity:-1}])("rejects stale or invalid choices %o", patch => {
    expect(() => parseSowing({...input,...patch},today)).toThrow();
  });
  it("splits across measured rows, preserving calendar links, assignment, seasons and care dates", () => {
    const result = buildSchedule({...input,method:"transplant",indoorWeeks:2},state,ctx);
    expect(result.plantings.map(p => p.bed_feet)).toEqual([4,1]);
    expect(result.plantings[0]).toMatchObject({ season:2026,status:"planned",sow_date:today,
      transplant_date:"2027-01-04", harvest_start:"2027-01-11", termination_date:"2027-01-17", days_to_maturity:7 });
    expect(result.tasks).toHaveLength(8);
    expect(result.tasks.every(t => t.source === "planting" && t.assigned_to === "hand" &&
      result.plantings.some(p => p.id === t.planting_id))).toBe(true);
    expect(result.tasks).toContainEqual(expect.objectContaining({type:"sow",title_es:expect.any(String),location_place:"greenhouse"}));
    expect(result.tasks).toContainEqual(expect.objectContaining({planting_step:"care",due_date:"2027-01-06"}));
  });
  it("releases a row only after the old crop is pulled and uses the same date for review, planting and work", () => {
    const plan = parseSowing({...input,target:8,onlyRow:"Q1 · Row 1",method:"transplant",indoorWeeks:2},today);
    const old = {...buildSchedule(input,state,ctx).plantings[0], item_id:"another", sow_date:"2026-11-23",
      harvest_start:"2026-12-30", harvest_end:"2027-01-03", termination_date:"2027-01-03"};
    const held = {...state,fields:[old]};
    const result = buildSchedule(plan,held,ctx);
    expect(result.review.runs[0]).toMatchObject({sow:today,transplant:"2027-01-04",rows:"Q1 · Row 1 · 4 ft"});
    expect(result.plantings[0].transplant_date).toBe("2027-01-04");
    expect(result.tasks).toContainEqual(expect.objectContaining({type:"transplant",due_date:"2027-01-04",location_rows:"1"}));
    expect(() => buildSchedule({...plan,method:"direct_seed",indoorWeeks:0},held,ctx)).toThrow(/space/);
    for (const termination_date of ["2027-01-04", null]) {
      expect(() => buildSchedule(plan,{...state,fields:[{...old,termination_date}]},ctx)).toThrow(/space/);
    }
  });
  it("sizes and discloses a full picking window even for a one-week request", () => {
    const plan = {...input,duration:14,target:8};
    const result = buildSchedule(plan,state,ctx);
    expect(result.review.runs[0]).toMatchObject({amount:8,through:"2027-01-24"});
    expect(result.review.warning).toMatch(/7 days past your target.*2027-01-24/);
    expect(result.plantings.map(p => p.bed_feet)).toEqual([4,4]);
    expect(() => buildSchedule({...plan,target:9},state,ctx)).toThrow(/space/);
  });
  it("restricts planting to a measured row and never spills into another row without permission", () => {
    const onlyRow = "Q1 · Row 2";
    const restricted = parseSowing({...input,onlyRow,target:8},today);
    const result = buildSchedule(restricted,state,ctx);
    expect(result.review.runs[0].rows).toBe(onlyRow+" · 4 ft");
    expect(result.plantings[0]).toMatchObject({location_quadrant:1,location_rows:"2",task_assignee_ids:["hand"]});
    expect(() => buildSchedule({...restricted,target:10},state,ctx)).toThrow(/space/);
    expect(() => buildSchedule({...restricted,onlyRow:"Q2 · Row 2"},state,ctx)).toThrow(/space/);
    expect(() => parseSowing({...input,onlyRow:"unknown"},today)).toThrow();
    expect(() => parseSowing({...input,method:"trays",onlyRow},today)).toThrow();
  });
  it("uses whole feet on fractional rows, even on the busiest day of a sowing", () => {
    const measured = {...state, layout:JSON.stringify({quadrants:{1:{rows:2,rowFeet:4.5}}})};
    expect(buildSchedule(input,measured,ctx).plantings.map(p => p.bed_feet)).toEqual([4,1]);
    expect(() => buildSchedule({...input,target:18},measured,ctx)).toThrow(/space/);
    const upcoming = buildSchedule({...input,first:"2027-01-26",target:6,onlyRow:"Q1 · Row 1"},measured,ctx);
    const held = {...measured, fields:upcoming.plantings};
    expect(() => buildSchedule({...input,target:4,onlyRow:"Q1 · Row 1"},held,ctx)).toThrow(/space/);
    expect(buildSchedule(input,held,ctx).plantings.map(p => p.location_rows)).toEqual(["2","1"]);
  });
  it("creates distinct care tasks for duplicate full-length job keys", () => {
    const job = { id:"abcdefghij123456", title:"Weed", day:2, from:"sow" };
    const withJobs = {...state,item:{...state.item,standard_tasks:[job,{...job,title:"Thin"}]}};
    const tasks = buildSchedule({...input,target:6},withJobs,ctx).tasks;
    const keys = tasks.flatMap(t => t.source==="planting" && t.planting_step==="care" ? [t.generator_key] : []);
    expect(new Set(keys).size).toBe(2);
  });
  it("rejects overlapping cycles, duplicate days, lost space and missing layout", () => {
    const original = buildSchedule(input,state,ctx);
    const occupied = {...state,fields:original.plantings};
    expect(() => buildSchedule(input,occupied,ctx)).toThrow(/already/);
    expect(() => buildSchedule({...input,first:"2027-01-12"},occupied,ctx)).toThrow(/space/);
    expect(() => buildSchedule({...input,weeks:2},state,ctx)).toThrow(/space/);
    expect(() => buildSchedule({...input,capacity:5},{...state,layout:null},ctx)).toThrow(/measured/);
    expect(buildSchedule({...input,capacity:5},{...state,layout:null},{...ctx,preview:true}).review.warning).toMatch(/illustrative/);
  });
  it("checks recurring commitments beyond the generated task horizon", () => {
    const pending = {...state,item:{...state.item,recurring_sow_active:true,recurring_sow_interval_days:7,
      recurring_sow_anchor_date:today}};
    expect(() => buildSchedule({...input,first:"2027-02-15"},pending,ctx)).toThrow(/recurring/);
    expect(buildSchedule({...input,first:"2027-02-16"},pending,ctx).plantings).toHaveLength(2);
  });
  it("keeps trays out of the field calendar and checks recipe, peak additional space and duplicate batches", () => {
    const v:SowInput = {...input,method:"trays",capacity:10,weeks:2};
    const crops = {...state,recipes:[{id:"crop",name:"Basil micros",variety:null}]};
    const owner = {...ctx,person:"owner"};
    const result = buildSchedule(v,crops,owner);
    expect(result.plantings).toEqual([]);
    expect(result.tasks).toHaveLength(2);
    expect(result.tasks[0]).toMatchObject({source:"manual",microgreen_crop_id:"crop",assigned_to:"owner"});
    expect(() => buildSchedule({...v,capacity:9},crops,owner)).toThrow(/too few/);
    expect(() => buildSchedule(v,{...crops,recipes:[...crops.recipes,...crops.recipes]},owner)).toThrow(/single/);
    expect(() => buildSchedule(v,{...crops,batches:[{id:"batch",crop_id:"crop",sow_date:today}]},owner)).toThrow(/already/);
  });
});

const fake = vi.hoisted(() => ({ auth:vi.fn(), admin:vi.fn(), preview:vi.fn(), people:vi.fn() }));
vi.mock("@/lib/api-auth", () => ({requireAdmin:fake.auth}));
vi.mock("@/lib/supabase/server", () => ({createClient:() => ({})}));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient:fake.admin}));
vi.mock("@/lib/tasks/people", () => ({listTaskPeople:fake.people}));
vi.mock("@/lib/operations/preview", () => ({previewOnly:fake.preview}));
vi.mock("@/lib/utils", async importOriginal => ({...await importOriginal<typeof import("@/lib/utils")>(), todayPacific:() => "2026-12-21"}));
import { POST } from "@/app/api/planning/sowing/route";

function fixture(preview:boolean) {
  const rpc = vi.fn().mockResolvedValue({data:true,error:null});
  const tables:Record<string,unknown> = {
    farms:{id:"farm"},items:state.item,plantings:[],farm_settings:{value:state.layout},microgreen_crops:[],
    farm_tasks:[],microgreen_batches:[],
  };
  function from(table:string) {
    const result = () => ({data:tables[table],error:null});
    const q = {
      select:() => q, eq:() => q, or:() => q, in:() => q, gte:() => q, not:() => q, order:() => q,
      limit:result, single:result, maybeSingle:result, range:result,
    };
    return q;
  }
  fake.admin.mockReturnValue({from,rpc});
  fake.auth.mockResolvedValue({ok:true,user:{id:"owner"}});
  fake.preview.mockReturnValue(preview);
  fake.people.mockResolvedValue([{id:"owner",name:"Owner",role:"admin"},{id:"hand",name:"Farm hand",role:"harvester"}]);
  return {rpc,tables};
}
async function post(action:string, revision?:string, plan = input) {
  return POST(new Request("https://example.org/api/planning/sowing",{
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({plan,person:"hand",action,revision,confirmed:true}),
  }));
}

describe("manager approval route", () => {
  it("requires a fresh review after changing counts and never falls back to writing footage only", async () => {
    const {rpc}=fixture(false);
    const {revision}=await (await post("review",undefined,counted)).json();
    expect((await post("approve",revision,{...counted,startsPerSowing:13})).status).toBe(409);
    expect((await post("approve",revision,{...counted,startsPerSowing:undefined})).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({data:null,error:{code:"PGRST202"}});
    const unavailable=await post("approve",revision,counted);
    expect(unavailable.status).toBe(503);
    expect((await unavailable.json()).error).toMatch(/database update/);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect((await post("approve",revision,counted)).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls.every(([fn])=>fn==="approve_sowing_plan_v2")).toBe(true);
    expect(rpc.mock.calls[1][1].p_plan.plantings).toEqual([
      expect.objectContaining({quantity:10,quantity_unit:"plants",bed_feet:4}),
      expect.objectContaining({quantity:2,quantity_unit:"plants",bed_feet:1}),
    ]);
  });
  it("simulates counted plans without calling either approval function", async () => {
    const {rpc}=fixture(true);
    const {revision}=await (await post("review",undefined,counted)).json();
    expect(await (await post("simulate",revision,counted)).json()).toEqual({plantings:2,tasks:8,simulated:true});
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requires admin and makes forged preview approvals and simulations write-free", async () => {
    const {rpc} = fixture(true);
    fake.auth.mockResolvedValueOnce({ok:false,response:new Response(null,{status:403})});
    expect((await post("review")).status).toBe(403);
    const {revision} = await (await post("review")).json();
    expect((await post("approve",revision)).status).toBe(403);
    expect(await (await post("simulate",revision)).json()).toEqual({plantings:2,tasks:6,simulated:true});
    expect(rpc).not.toHaveBeenCalled();
  });
  it("recomputes the entire preview before writing, with one transaction and no partial retries", async () => {
    const {rpc,tables} = fixture(false);
    const {revision} = await (await post("review")).json();
    expect((await post("approve",revision,{...input,target:8})).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    expect((await post("approve",revision)).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("approve_sowing_plan_v1",{p_plan:expect.objectContaining({person:"hand",actor:"owner"})});
    tables.plantings = buildSchedule(input,state,ctx).plantings;
    expect((await post("approve",revision)).status).toBe(409);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("rejects a manual or generated sow job added after review", async () => {
    const {rpc,tables} = fixture(false);
    const {revision} = await (await post("review")).json();
    tables.farm_tasks = [{id:"manual",due_date:today}];
    const res = await post("approve",revision);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/sow task/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("requires a new review when the roster, row selection or in-flight transaction changes", async () => {
    const {rpc} = fixture(false);
    const plan = {...input,target:6,onlyRow:"Q1 · Row 1"};
    const {revision} = await (await post("review",undefined,plan)).json();
    expect((await post("approve",revision,{...plan,onlyRow:"Q1 · Row 2"})).status).toBe(409);
    fake.people.mockResolvedValueOnce([{id:"owner",name:"Owner",role:"admin"}]);
    expect((await post("approve",revision,plan)).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({data:false,error:null});
    expect((await post("approve",revision,plan)).status).toBe(409);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("never offers or accepts farm hands for tray work", async () => {
    const {rpc,tables} = fixture(false);
    tables.microgreen_crops = [{id:"crop",name:"Basil micros",variety:null}];
    const trays:SowInput = {...input,method:"trays",capacity:10};
    const {revision,people} = await (await post("review",undefined,trays)).json();
    expect(people.map((p:{id:string}) => p.id)).toEqual(["owner"]);
    expect((await post("approve",revision,trays)).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
  });
});

it("keeps the Corn Field separate and counts a backup only once planted", () => {
  const layout=JSON.stringify({quadrants:{3:{rows:1,rowFeet:5}}});
  const existing={...buildSchedule(input,state,ctx).plantings[0],item_id:"other",location_quadrant:3};
  const run=(label:string, patch={})=>buildSchedule(input,{...state,layout,
    fields:[{...existing,location_rows:label,...patch}]},ctx);
  expect(run("Corn Field 1-3").review.runs[0].rows).toContain("Q3 · Row 1");
  for(const label of ["Corn Field","Corn Field 0-2","Corn Field 1-9","Corn Field 1, 3-"])
    expect(()=>run(label)).toThrow(/locations/);
  expect(()=>run("Corn Field 2",{location_quadrant:1})).toThrow(/locations/);
  expect(()=>run("1")).toThrow(/space/);
  const backup={crop_name:"Shiso (backup if no basil)"};
  expect(run("1",backup).plantings).toHaveLength(1);
  expect(()=>run("1",{...backup,status:"planted"})).toThrow(/space/);
});
it("respects full sowing windows without claiming adjacent dates",()=>{
  const job={id:"window",starts_on:"2026-12-20",due_date:"2026-12-26"};
  expect(()=>buildSchedule(input,{...state,fieldTasks:[job]},ctx)).toThrow(/sow task/);
  expect(buildSchedule(input,{...state,fieldTasks:[{...job,starts_on:"2026-12-22"}]},ctx).plantings).toHaveLength(2);
  expect(()=>buildSchedule({...input,method:"trays",capacity:12},{...state,recipes:[{id:"crop",name:"Basil micros",variety:null}],
    trayTasks:[{...job,microgreen_crop_id:"crop"}]},ctx)).toThrow(/sow task/);
});
