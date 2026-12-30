import { describe,it,expect } from "vitest";
import { packetKey, packetTerms, packetCsv, purchaseSchedule } from "@/lib/operations/seed-purchases";
import { seedOrderList } from "@/lib/planting-calendar/seed-order";
import type { PlantingRow } from "@/lib/planting-calendar/types";

const plant:PlantingRow={
  id:"a",crop_name:"Mustard",variety:" Red Frills ",category:"leaf",item_id:"m",status:"planned",planting_stock:"seeds",
  sow_date:"2027-01-03",transplant_date:null,harvest_start:null,harvest_end:null,termination_date:null,
  days_to_maturity:null,quantity:6,quantity_unit:"row_ft",location:null,notes:null,
  location_place:"farm",location_quadrant:1,location_rows:"2",
};
const lines=seedOrderList([plant,{...plant,id:"b",quantity:14,sow_date:"2027-01-13"}],
  new Map([["m",{name:"Mustard",seeds_per_cell:null,seeds_per_row_ft:10}]]),
  [{id:"seed",itemId:"m",variety:"red frills",onHand:80,unit:"seeds",status:"active",packedForYear:null}],
  {quadrants:{}},{start:"2026-12-29",end:"2027-12-29"});
const terms={vendor:"Example",days:7,seeds:50,cents:320};
const key=packetKey("m","red frills");
const book={[key]:terms};
const [line]=lines;
describe("buying seed against dated sowings",()=>{
  it("uses the first uncovered date and rounds packets up once",()=>{
    const {orders}=purchaseSchedule(lines,book);
    expect(orders[0]).toMatchObject({first:"2027-01-13",short:120,packets:3,cost:960,
      schedule:[{date:"2027-01-13",by:"2027-01-06",packets:3,remainder:30}]});
    expect(purchaseSchedule(lines,{[key]:{...terms,seeds:60,days:12}}).orders[0])
      .toMatchObject({packets:2,cost:640,schedule:[{by:"2027-01-01",packets:2,remainder:0}]});
  });
  it("credits earlier packets, merges same-day sowings and works across the year boundary",()=>{
    const rows=[...line.sowings!].reverse();
    const raw={...line,onHandSeeds:0,toOrder:200,sowings:rows};
    const actual=purchaseSchedule([raw],book).orders[0];
    expect(actual.schedule).toEqual([
      {date:"2027-01-03",by:"2026-12-27",packets:2,remainder:40},
      {date:"2027-01-13",by:"2027-01-06",packets:2,remainder:0},
    ]);
    expect(purchaseSchedule([{...raw,sowings:rows.map(r=>({...r,date:"2027-01-06"}))}],book).orders[0].schedule)
      .toEqual([{date:"2027-01-06",by:"2026-12-30",packets:4,remainder:0}]);
  });
  it("keeps unknown terms and untrusted quantities out of automatic recommendations",()=>{
    expect(purchaseSchedule(lines,{}).orders[0]).toMatchObject({terms:null,packets:0,cost:null,schedule:[]});
    for (const patch of [{toOrder:null},{onHandSeeds:null},{stockReview:"verify"},{sowings:[]},
      {seedsNeeded:100},{toOrder:1},{lotChecks:[{id:"other",reason:"Verify",label:"Similar name"}]}]) {
      expect(purchaseSchedule([{...line,...patch}],book)).toEqual({orders:[],review:1});
    }
    expect(purchaseSchedule([{...line,toOrder:0}],book)).toEqual({orders:[],review:0});
  });
  it("exports only entered costs and quotes supplier text safely",()=>{
    const {orders}=purchaseSchedule(lines,{[key]:{...terms,vendor:"  =1+1",cents:null}});
    expect(packetCsv(orders,"2027-01-08")).toContain("2027-01-06,2027-01-13,Mustard · Red Frills,'=1+1,3,50,,30,Confirm delivery timing");
    expect(packetCsv(orders,"2027-01-20")).toContain("Confirm past sowing");
  });
  it.each([{days:1.5},{days:-1},{days:366},{seeds:0},{seeds:3.5},{vendor:"bad\nline"},{cents:-2},{cents:0.5}])
    ("rejects invalid terms %o",patch=>expect(packetTerms({...terms,...patch})).toBeNull());
});
