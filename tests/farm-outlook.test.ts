import {describe,expect,it} from "vitest";
import {buildWork,defaults,workload,expansion,example,type Job} from "@/lib/farm-plan/capacity";
import {parseIntent,understand,examples,topics} from "@/lib/farm-plan/questions";
import {outlook} from "@/lib/farm-plan/outlook";
import {answer} from "@/lib/farm-plan/answers";
import {practiceDashboard,practicePlan} from "@/app/about/phase-8/example";
import {samplePlan} from "@/app/about/phase-7/examples";

const today="2026-12-29";
const team=[{id:"owner",name:"Owner",owner:true},{id:"hand",name:"Team",owner:false}];
const job=(x:Partial<Job>={}):Job=>({assigned_to:null,assignee_ids:null,due_date:today,type:"sow",source:"manual",
  status:"open",stage_group_id:null,stage_index:null,microgreen_batch_id:null,microgreen_crop_id:null,...x});
describe("crew planning",()=>{
  it("charges the whole team once per person, uses deadlines and keeps anyone jobs separate",()=>{
    const work=buildWork(today,team,[job({due_date:"2026-12-01",assignee_ids:["hand","hand","owner"]}),
      job({source:"planting"}),job(),job({due_date:"2027-01-05",assigned_to:"gone"}),
      job({due_date:"2027-02-07"}),job({status:"completed"}),job({status:"cancelled"})]);
    const input=defaults(work);
    input.hours={owner:0,hand:0};
    const [first,second]=workload(today,work,input)!;
    expect(first).toMatchObject({tasks:3,overdue:1,need:2,unassigned:0.5,short:2,extra:1});
    expect(first.people.map(p=>p.need)).toEqual([1,0.5]);
    expect(second.missing).toBe(0.5);
    expect(workload(today,work,{...input,standardWeek:0})).toBeNull();
  });
  it("keeps microgreen jobs with the owner and hides blocked stages",()=>{
    const work=buildWork(today,team,[job({stage_group_id:"a",stage_index:1,status:"snoozed"}),
      job({stage_group_id:"a",stage_index:2}),job({assigned_to:"hand",microgreen_crop_id:"c"})]);
    expect(work.deferred).toBe(1);
    expect(work.loads).toEqual([{ids:["owner"],week:0,kind:"Sowing",count:1,late:0}]);
  });
});
describe("larger field and crew workloads",()=>{
  it("keeps 10,000 work orders and 300 crop forecasts complete",()=>{
    const data=practicePlan();
    const ids=Array.from({length:300},(_,i)=>"crop-"+i);
    data.items=ids.map(id=>({...data.items[0],id,name:id}));
    data.windows=ids.flatMap(itemId=>data.windows.map(w=>({...w,itemId})));
    data.bookings=ids.flatMap(itemId=>data.bookings.map(b=>({...b,itemId})));
    data.forecast=ids.flatMap(itemId=>data.forecast.map(d=>({...d,itemId})));
    data.succession={rows:ids.map(label=>({label,feet:25,holds:[]})),unresolved:0,yields:[]};
    const jobs=Array.from({length:10000},()=>job({assigned_to:"hand"}));
    const start=performance.now();
    const work=buildWork(today,team,jobs);
    const result=outlook(data);
    console.log("Phase 8 scale check in ms",Math.round(performance.now()-start));
    expect(work.loads).toHaveLength(1);
    expect(work.loads[0].count).toBe(10000);
    expect(result.rotations).toHaveLength(300);
    expect(result.rotations.every(r=>r.usable)).toBe(true);
    expect(result.gaps).toHaveLength(900);
  },15000);
});
describe("scenario comparisons",()=>{
  it("uses full lengths after allowing for paths and shows no yield by default",()=>{
    const s=expansion(example)!;
    expect(s.before).toMatchObject({rows:130,feet:3250,output:null});
    expect(s.after).toMatchObject({rows:1306,feet:32650,output:null});
    expect(expansion({...example,rate:0.1,cycles:2})?.after.output).toBe(6530);
  });
  it.each([{current:-1},{pitch:0},{usable:110},{length:NaN},{workWeek:0},{rate:Infinity},{cycles:1.5}])("rejects %o",input=>{
    expect(expansion({...example,...input})).toBeNull();
  });
});
describe("succession review",()=>{
  it("keeps a real weekly deficit visible alongside a separate delivery timing risk",()=>{
    const p=practicePlan();
    p.windows[1].end="2027-01-14";
    const result=outlook(p);
    expect(result.rotations[0]).toMatchObject({target:6,checkDate:true});
    expect(result.gaps[0].reason).toContain("Check timing");
  });
  it("fits trays before field space opens and discloses the extra picking week",()=>{
    const p=practicePlan();
    Object.assign(p.items[0],{sow_method:"transplant",indoor_start_weeks:2,days_to_maturity:7,harvest_window_days:14});
    p.succession!.rows = p.succession!.rows.filter(r=>r.label==="Q1 · Row 15");
    const [plan]=outlook(p).rotations;
    expect(plan).toMatchObject({usable:true,feet:24,sow:"2026-12-23"});
    expect(plan.holds[0]).toContain("Sow 2026-12-23 · Plant out 2027-01-06 · Q1 · Row 15 · 12 ft");
    expect(plan.extension).toMatch(/7 days past your target.*2027-02-09/);
    p.succession!.rows[0].holds[0].through="2027-01-06";
    expect(outlook(p).rotations[0].usable).toBe(false);
  });
  it("prevents overlapping proposals and leaves the measured map unchanged",()=>{
    const p=practicePlan();
    // Keep Row 15 occupied through every run. In the interactive sample
    // it opens on January 6, leaving space for the second crop.
    p.succession!.rows[1].holds[0].through="2027-02-15";
    const saved=JSON.stringify(p.succession);
    const id="mint";
    p.items.push({...p.items[0],id,name:"Mint"});
    p.windows.push(...p.windows.map(w=>({...w,itemId:id,name:"Mint"})));
    p.forecast.push(...p.forecast.map(d=>({...d,itemId:id})));
    p.bookings.push(...p.bookings.map(d=>({...d,itemId:id})));
    const plans=outlook(p).rotations;
    expect(plans.map(s=>s.usable)).toEqual([true,false]);
    expect(plans[1].holds).toEqual([]);
    expect(JSON.stringify(p.succession)).toBe(saved);
  });
  it("splits a recurring run at an event and blocks incomplete order data",()=>{
    const p=practicePlan();
    p.skipped=1;
    p.skippedUpcoming=0;
    expect(outlook(p).rotations).toHaveLength(1);
    expect(outlook(p,true).rotations).toEqual([]);
    p.skippedUpcoming=1;
    expect(outlook(p).rotations).toEqual([]);
    p.skippedUpcoming=0;
    p.forecast=p.forecast.map(d=>d.week===4?{...d,eventQty:1}:d);
    expect(outlook(p).rotations).toEqual([]);
  });
  it("sizes the full confirmed run, reserves space only in memory and preserves one-off orders",()=>{
    const {confirmed}=practiceDashboard();
    expect(confirmed?.rotations).toHaveLength(1);
    expect(confirmed?.rotations[0]).toMatchObject({sow:"2026-12-23",target:6,weeks:3,usable:true,feet:18,checkDate:false,fromForecast:false});
    expect(outlook(samplePlan()).rotations).toEqual([]);
  });
  it("does not turn an unknown harvest, one-off event or incomplete order into a planting",()=>{
    const p=samplePlan();
    p.windows=[];
    expect(outlook(p).gaps[0].amount).toBeNull();
    p.forecast=p.forecast.map(d=>({...d,eventQty:1}));
    expect(outlook(p,true).rotations).toEqual([]);
    p.skipped=1;
    expect(outlook(p,true).rotations).toEqual([]);
  });
});
describe("read-only farm questions",()=>{
  it.each(topics)("recognizes %s without the provider",topic=>{
    expect(understand(examples[topic])?.topic).toBe(topic);
  });
  it("restricts the classifier to an allowed scope and text supplied by the user",()=>{
    const q="When do we pick Basil?";
    expect(parseIntent({topic:"harvest",horizon:"week",crop:"Basil"},q)).toBeTruthy();
    expect(parseIntent({topic:"delete",horizon:"week",crop:""},q)).toBeNull();
    expect(parseIntent({topic:"harvest",horizon:"week",crop:"Mint"},q)).toBeNull();
    expect(understand("change my password")).toBeNull();
  });
  it("uses outstanding picks, not the full order",()=>{
    const d=practiceDashboard();
    const lines=answer(understand(examples.harvest)!,d,d.confirmed,null,null,"lb","");
    expect(lines[0]).toContain("2026-12-22 · PRESS · Basil · 4 BU");
    expect(lines.join(" ")).not.toContain("18 BU");
  });
});
