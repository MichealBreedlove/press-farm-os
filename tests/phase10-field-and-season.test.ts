import { describe,expect,it } from "vitest";
import { sampleFieldGuide } from "@/lib/operations/field-guide";
import { filters,rowAtlas } from "@/lib/operations/row-atlas";
import { example } from "@/lib/farm-plan/capacity";
import { trialDimensions } from "@/lib/farm-plan/blocks";
import { sampleCosts,seasonModel,seasonCsv } from "@/lib/farm-plan/season-model";

describe("measured row map",()=>{
  const base=sampleFieldGuide();
  const data={...base,setting:{value:JSON.stringify({quadrants:{1:{rows:3,rowFeet:20},3:{rows:4,rowFeet:25}}})}};
  it("counts measured regular rows once, with partial use, whole rows and independent corn lanes",()=>{
    const before=JSON.stringify(data);
    const map=rowAtlas(data,data.today);
    expect(map).toMatchObject({total:160,occupied:35,free:125});
    expect(map.rows.find(r=>r.id==="3-regular-1")).toMatchObject({free:15,pick:{date:"2027-02-10"}});
    expect(map.rows.find(r=>r.id==="3-corn-1")?.free).toBeNull();
    expect(map.rows.filter(filters.Upcoming).map(r=>r.row)).toEqual([3]);
    expect(rowAtlas(data,"2027-01-22")).toMatchObject({occupied:45,free:115});
    expect(JSON.stringify(data)).toBe(before);
  });
  it("uses transplant and pull dates, keeping rows occupied after the last pick",()=>{
    const field={...data,plantings:[{...base.plantings[0],transplant_date:"2027-01-20"}]};
    expect(rowAtlas(field,"2027-01-19").occupied).toBe(0);
    expect(rowAtlas(field,"2027-01-20").occupied).toBe(10);
    expect(rowAtlas(field,"2027-02-25").rows.filter(filters["Harvest now"])).toHaveLength(1);
    expect(rowAtlas(field,"2027-02-26").rows.filter(filters["Harvest now"])).toHaveLength(0);
    expect(rowAtlas(field,"2027-02-28").occupied).toBe(10);
    expect(rowAtlas(field,"2027-03-01").occupied).toBe(0);
  });
  it("withholds unmeasured, overbooked and open-ended space",()=>{
    expect(rowAtlas({...base,setting:null},base.today).free).toBe(0);
    const unknown={...base.plantings[0],termination_date:null};
    const m=rowAtlas({...data,plantings:[unknown]},data.today);
    expect(m).toMatchObject({occupied:10,free:135,check:15});
    const over=rowAtlas({...data,plantings:[{...unknown,bed_feet:30}]},data.today);
    expect(over.occupied).toBe(25);
    expect(over.rows.filter(filters["Space now"]).some(r=>r.id==="3-regular-1")).toBe(false);
  });
});

describe("mapped season budget",()=>{
  const s={...example,acres:1,usable:100,length:100,cycles:2,rate:2};
  const d={...trialDimensions,width:100,lane:0,headland:100,group:25};
  const c={...sampleCosts,weeks:10,staff:2,wage:20,flow:10,pumpHours:6,waterPrice:4,fixed:100};
  it("uses only complete rows within headlands for all seasonal and weekly loads",()=>{
    const m=seasonModel(s,d,c,"lb","Chard")!;
    expect(m.areaLimit).toBe(108);
    expect(m.mapped).toMatchObject({rows:50,feet:5000,hours:100,staff:3,short:20,gallons:5000,
      seasonWater:50000,production:20000,packed:18000,labor:20000,irrigation:200,materials:2000,cost:22300});
    expect(m.mapped.waterShort).toBeCloseTo(5000/600-6);
    expect(m.mapped.perUnit).toBeCloseTo(22300/18000);
  });
  it("avoids fictitious output and division by zero at full loss or missing yield",()=>{
    expect(seasonModel(s,d,{...c,loss:100},"lb","Chard")?.mapped).toMatchObject({packed:0,perUnit:null});
    expect(seasonModel({...s,rate:null},d,c,"lb","Trial")?.mapped).toMatchObject({packed:null,perUnit:null});
    for(const patch of [{loss:101},{flow:0},{water:NaN},{weeks:53},{staff:1.5},{wage:-1}])
      expect(seasonModel(s,d,{...c,...patch},"lb","Trial")).toBeNull();
    expect(seasonModel(s,{...d,headland:500},c,"lb","Trial")).toBeNull();
  });
  it("exports a stable comparison with independent inputs, units and safe cell values",()=>{
    const edit={...c};
    const pin=seasonModel(s,d,edit,"lb","=bad")!;
    edit.wage=25;
    const next=seasonModel({...s,rate:1},d,edit,"bunches","Basil")!;
    const csv=seasonCsv(next,pin);
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv).toContain("Pinned trial,'=bad,lb");
    expect(csv).toContain("Mapped trial,Basil,bunches");
    expect(pin.costs.wage).toBe(20);
    expect(next.mapped.cost-pin.mapped.cost).toBe(5000);
  });
});
