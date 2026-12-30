import {describe,expect,it} from "vitest";
import {practicePlan} from "@/app/about/phase-8/example";
import {outlook} from "@/lib/farm-plan/outlook";
import {defaults,workload} from "@/lib/farm-plan/capacity";
import {applyChoice,availability,balanceCrew,reviewAssignment,shiftCsv,staffWork,type StaffJob} from "@/lib/farm-plan/staffing";
import {buildSchedule,type SowState,type SowInput} from "@/lib/planning/scheduling";

describe("automatic succession options",()=>{
  it("finds a reduced repeated target, carries the dates into approval and leaves the field unchanged",()=>{
    const data=practicePlan(), item=data.items[0];
    const rows=[{label:"Q1 · Row 14",feet:25,holds:[{from:data.today,through:"2027-02-28",feet:13}]}];
    data.succession!.rows=rows;
    const before=JSON.stringify(data);
    const full=outlook(data).rotations[0];
    expect(full).toMatchObject({target:6,usable:false,holds:[]});
    const option=full.alternative!;
    expect(option).toMatchObject({target:4,weeks:3,runs:3,feet:12,usable:true});
    expect(option.dates?.map(d=>d.sow)).toEqual(["2026-12-23","2026-12-30","2027-01-06"]);
    const state:SowState={item:{...item,standard_tasks:[]},recipes:[],layout:null,fields:[],trayTasks:[],batches:[]};
    const input:SowInput={today:data.today,itemId:item.id,unit:"bu",method:"direct_seed",size:"full",variety:"",
      first:option.first,weeks:option.weeks,days:21,duration:7,target:option.target,rate:1,capacity:0,
      indoorWeeks:0,estimates:false,trial:false};
    const result=buildSchedule(input,state,{preview:true,actor:"a",person:"b",farmId:"f",id:()=>crypto.randomUUID(),
      exampleSpace:data.succession});
    expect(result.plantings.map(p=>p.bed_feet)).toEqual([4,4,4]);
    expect(result.tasks).toHaveLength(6);
    expect(JSON.stringify(data)).toBe(before);
  });
  it("avoids existing sowing windows, including boundaries, and never proposes a one-off",()=>{
    const data=practicePlan();
    data.sowingWindows=[{itemId:data.items[0].id,from:"2026-12-17",to:"2026-12-23"}];
    const run=outlook(data).rotations[0];
    expect(run.usable).toBe(false);
    expect(run.alternative).toMatchObject({week:4,sow:"2026-12-30",weeks:2,target:6,usable:true});
    data.sowingWindows[0].from="2026-12-30";
    data.sowingWindows[0].to="2027-01-05";
    expect(outlook(data).rotations[0].alternative).toBeUndefined();
    data.sowingWindows=null;
    expect(outlook(data).rotations[0]).toMatchObject({usable:false,room:"Refresh to verify existing sowing dates"});
  });
  it("respects unknown locations, tiny strips, conflicting runs and transplant lead time",()=>{
    const data=practicePlan();
    data.succession!.unresolved=1;
    expect(outlook(data).rotations[0].alternative).toBeUndefined();
    data.succession!.unresolved=0;
    data.succession!.rows=[{label:"Q1 · Row 14",feet:0.9,holds:[]}];
    expect(outlook(data).rotations[0].alternative).toBeUndefined();
    Object.assign(data.items[0],{sow_method:"transplant",indoor_start_weeks:2,days_to_maturity:7});
    data.succession!.rows[0].feet=4;
    const option=outlook(data).rotations[0].alternative!;
    expect(option.dates?.[0]).toMatchObject({sow:"2026-12-23",plantOut:"2027-01-06",harvest:"2027-01-13",amount:2});
  });
  it("blocks a second pack of the same crop on proposed sowing days",()=>{
    const data=practicePlan();
    data.items[0].unit_type="bu,ea";
    data.windows.push(...data.windows.map(w=>({...w,yields:{ea:12}})));
    data.forecast.push(...data.forecast.map(d=>({...d,unit:"ea"})));
    data.bookings.push(...data.bookings.map(d=>({...d,unit:"ea"})));
    // A single catalog rate covers only one of these packs. Existing
    // commitments still apply independently of the ordered unit.
    data.sowingWindows=[{itemId:data.items[0].id,from:"2026-12-22",to:"2027-01-07"}];
    expect(outlook(data).rotations.some(p=>p.usable || !!p.alternative)).toBe(false);
  });
});

const today="2026-12-21";
const crew=[{id:"a",name:"Avery",owner:true},{id:"b",name:"Sam",owner:false}];
const job=(id:string,patch:Partial<StaffJob>={}):StaffJob=>({
  id,title:"Prepare mix",source:"manual",type:"maintenance",stage_index:null,stage_group_id:null,
  microgreen_batch_id:null,microgreen_crop_id:null,due_date:today,starts_on:today,due_time:null,
  updated_at:"v1",planting_id:null,status:"open",assigned_to:null,assignee_ids:[],...patch,
});
describe("day-by-day crew recommendations",()=>{
  it("spreads assignments by hours, applies only reviewed work and keeps totals unchanged",()=>{
    const work=staffWork(today,crew,[job("1",{assigned_to:"a"}),job("2"),job("3"),job("4")]);
    const model=defaults(work),limits=availability(work);
    const {pending}=balanceCrew(today,work,model,limits)!;
    expect(pending.map(c=>c.person?.name)).toEqual(["Sam","Avery","Sam"]);
    const changed=applyChoice(work,pending[0],today);
    expect(applyChoice(changed,pending[0],today)).toBe(changed);
    expect(workload(today,changed,model)![0]).toMatchObject({tasks:4,need:2,unassigned:1});
    expect(workload(today,work,model)![0].unassigned).toBe(1.5);
    expect(balanceCrew(today,changed,model,limits)?.pending).toHaveLength(2);
    expect(reviewAssignment(pending[0])).not.toBe(reviewAssignment({...pending[0],day:"2026-12-22"}));
  });
  it("protects staged, timed, shared, linked, deferred, snoozed and owner work",()=>{
    const work=staffWork(today,crew,[job("1",{source:"planting"}),job("2",{planting_id:"p"}),job("3",{due_time:"10:00"}),
      job("4",{stage_group_id:"chain",stage_index:1,status:"snoozed"}),job("5",{stage_group_id:"chain",stage_index:2}),
      job("6",{microgreen_crop_id:"crop"}),job("7",{assignee_ids:["a","b"]}),job("8",{status:"completed"}),
      job("9",{stage_group_id:"b",stage_index:1}),job("10",{microgreen_batch_id:"batch"})]);
    const plan=balanceCrew(today,work,defaults(work),availability(work))!;
    expect(plan.pending).toHaveLength(0);
    expect(plan.locked.map(c=>c.slot.id)).not.toContain("5");
    expect(plan.locked.filter(c=>c.slot.id==="7")).toHaveLength(2);
    expect(plan.locked.find(c=>c.slot.id==="6")?.person?.id).toBe("a");
  });
  it("honors days off, daily and weekly capacity, windows, overdue work and safe export",()=>{
    const work=staffWork(today,crew,[
      job("1",{starts_on:"2026-12-16",due_date:"2026-12-16",title:"  =1+1"}),
      job("2",{due_date:"2026-12-23"}),job("3",{due_date:"2026-12-23"}),job("4",{due_date:"2026-12-23"}),
      job("5",{due_date:"2026-12-29",starts_on:"2026-12-29"}),job("6",{assigned_to:"a"})]);
    const model=defaults(work),limits=availability(work);
    limits.a.daily=0; limits.b.off=[1]; limits.b.daily=0.5; model.hours.b=1;
    const plan=balanceCrew(today,work,model,limits)!;
    expect(plan.pending.map(p=>p.person?p.day:null)).toEqual([null,"2026-12-22","2026-12-23",null,"2026-12-29"]);
    expect(plan.pressure[0]).toMatchObject({day:today,cap:0,minutes:30});
    expect(shiftCsv(plan)).toContain("'=1+1");
    limits.b.off=[7];
    expect(balanceCrew(today,work,model,limits)).toBeNull();
    limits.b.off=[];
    limits.b.daily=25;
    expect(balanceCrew(today,work,model,limits)).toBeNull();
  });
});
