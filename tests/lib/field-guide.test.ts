import { describe, expect, it } from "vitest";
import { fieldRows, readMeasurements, sampleFieldGuide, serializeMeasurements, survey } from "@/lib/operations/field-guide";

describe("guided field measurements",()=>{
  it("does not import estimated calendar lengths and counts when the layout is missing",()=>{
    const fixture=sampleFieldGuide();
    const data={...fixture,setting:null};
    const {draft,required}=survey(data);
    expect(Object.keys(draft)).toEqual(["1","2","3","4"]);
    expect(draft[3]).toEqual({rows:"",rowFeet:""});
    expect(readMeasurements(draft,required)).toBeNull();
    expect(serializeMeasurements(data,{quadrants:{3:{rows:5,rowFeet:25}}})).toBeNull();
  });
  it("validates each quadrant, booked row, recorded bed length and precision",()=>{
    const data=sampleFieldGuide();
    const {draft,required}=survey(data);
    expect(required[3]).toEqual({rows:3,rowFeet:10});
    for (const [rows,rowFeet] of [["2","25"],["4","9"],["4","25.45"],["4","501"],["61","25"],["2.5","25"],["4",""],["4","-1"]]) {
      expect(readMeasurements({...draft,3:{rows,rowFeet}},required)).toBeNull();
    }
    expect(readMeasurements({...draft,3:{rows:"3",rowFeet:"25.5"}},required)?.quadrants[3]).toEqual({rows:3,rowFeet:25.5});
  });
  it("keeps existing quadrants and unrelated metadata and refuses corrupt saved data",()=>{
    const data=sampleFieldGuide();
    const qs={1:{rows:3,rowFeet:20},3:{rows:4,rowFeet:25}};
    data.setting={value:JSON.stringify({note:"keep",quadrants:{...qs,1:{...qs[1],name:"north"}}})};
    const saved=serializeMeasurements(data,{quadrants:{...qs,1:{rows:4,rowFeet:22}}});
    expect(JSON.parse(saved!)).toEqual({note:"keep",quadrants:{...qs,1:{rows:4,rowFeet:22,name:"north"}}});
    expect(serializeMeasurements(data,{quadrants:{3:qs[3]}})).toBeNull();
    expect(serializeMeasurements(data,{quadrants:{...qs,21:qs[3]}})).toBeNull();
    data.setting={value:"{"};
    expect(survey(data).invalid).toBe(true);
    expect(serializeMeasurements(data,{quadrants:qs})).toBeNull();
  });
});

describe("row map",()=>{
  it("distinguishes ordinary, upcoming and independent Corn Field rows",()=>{
    const data=sampleFieldGuide();
    const rows=fieldRows(data,data.today).areas.flatMap(a=>a.rows);
    expect(rows.find(r=>r.name==="Q3 row 1")?.crops).toEqual(["Golden Frills Mustard"]);
    expect(rows.find(r=>r.name==="Q3 row 3")?.status).toBe("Upcoming");
    expect(rows.find(r=>r.name==="Q3 Corn Field row 1")?.crops).toEqual(["Corn"]);
    expect(rows.filter(r=>r.name.includes("Corn Field"))).toHaveLength(8);
    expect(fieldRows(data,"2027-01-22").areas.find(a=>a.name==="Q3")?.rows[2].crops).toEqual(["Basil"]);
  });
  it("flags incomplete dates and excess footage without treating a last pick as clearing the bed",()=>{
    const data=sampleFieldGuide();
    data.setting={value:JSON.stringify({quadrants:{3:{rows:4,rowFeet:15}}})};
    const crop={...data.plantings[0],termination_date:null};
    data.plantings=[crop];
    const row=()=>fieldRows(data,"2027-04-01").areas[0].rows[0];
    expect(row().status).toBe("Check dates");
    data.plantings.push({...crop,id:"second"});
    expect(row()).toMatchObject({used:20,feet:15,over:true});
  });
  it("keeps planted backup crops and excludes planned backups, cancelled crops and other gardens",()=>{
    const data=sampleFieldGuide();
    const crop={...data.plantings[0],crop_name:"Basil (backup)"};
    data.plantings=[crop,{...crop,id:"planned",status:"planned"},{...crop,id:"cancelled",status:"cancelled"},
      {...crop,id:"press",location_place:"press"},{...crop,id:"bad",location_rows:"Corn Field 9"}];
    const map=fieldRows(data,data.today);
    expect(map.areas.find(a=>a.name==="Q3")?.rows[0].current).toHaveLength(1);
    expect(map.review.map(p=>p.id)).toEqual(["bad"]);
  });
});
