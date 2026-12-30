import { expect,it } from "vitest";
import { blockPlan, blocksCsv, trialDimensions } from "@/lib/farm-plan/blocks";
import { example } from "@/lib/farm-plan/capacity";

it("keeps the trial area cap while fitting full rows and servicing each block",()=>{
  const plan=blockPlan(example,trialDimensions).plan!;
  expect(plan).toMatchObject({depth:660,across:76,deep:19,rows:1306,feet:32650,hours:653});
  expect(plan.blocks.reduce((n,b)=>n+b.rows,0)).toBe(1306);
  expect(plan.usable).toBeLessThanOrEqual(example.usable);
  expect(plan.blocks[0]).toMatchObject({id:"B1",x:0,y:12,width:80,length:25,rows:20});
  expect(plan.blocks[1].x).toBe(88);
  expect(plan.blocks[3].rows).toBe(16);
});

it("never places a partial band in a service lane or beyond the parcel",()=>{
  for(const width of [4,29,80,84,88,92,100,122,167,330,335.5]) {
    const d={...trialDimensions,width};
    const plan=blockPlan({...example,acres:0.5,usable:100},d).plan!;
    for (const b of plan.blocks) {
      expect(b.x+b.width).toBeLessThanOrEqual(width);
      expect(b.y+b.length+d.headland).toBeLessThanOrEqual(plan.depth+1e-8);
      expect(b.y).toBeGreaterThanOrEqual(d.headland);
      expect(b.rows).toBeLessThanOrEqual(d.group);
    }
    if(width===84) expect(plan.across).toBe(20);
  }
});
it("limits capacity by shape, validates clearances and refuses a partial rendering",()=>{
  const tight=blockPlan({...example,acres:0.5,usable:100},{...trialDimensions,headland:20}).plan!;
  expect(tight.rows).toBe(76);
  expect(tight.rowLimit).toBeGreaterThan(tight.rows);
  for(const bad of [{width:1},{width:NaN},{width:0},{lane:-1},{headland:340},{group:60.5},{group:0},{group:1,lane:0}])
    expect(blockPlan(example,{...trialDimensions,...bad}).plan).toBeNull();
});
it("exports the exact block list, escapes crop notes and leaves the original assumptions untouched",()=>{
  const frozen=Object.freeze({...example});
  const plan=blockPlan(frozen,trialDimensions).plan!;
  const csv=blocksCsv(plan,{B1:"  =1+2",B2:"Basil, purple"});
  const lines=csv.split("\r\n");
  expect(lines).toHaveLength(plan.blocks.length+1);
  expect(lines[1]).toContain("B1,20,25,4,500,0,12,80,'=1+2");
  expect(lines[2]).toContain('"Basil, purple"');
  expect(frozen).toEqual(example);
});
