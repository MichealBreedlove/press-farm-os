import {describe,expect,it,vi} from "vitest";
import {parseDays,type Outlook} from "@/lib/operations/weather";
import {irrigation,zones,zoneKey,type Zone} from "@/lib/operations/irrigation";

const now="2026-12-31";
const zone:Zone={name:"Basil",site:"farm",coefficient:0.8,rate:0.5,efficiency:80};
const day={day:now,low:46,high:78,rain:0.02,gust:6,referenceInches:0.2};
const weather:Outlook[]=[{town:"Yountville",days:[day,{...day,day:"2027-01-01"}]},
  {town:"St. Helena",days:[{...day,rain:0.5}]}];

describe("irrigation decisions",()=>{
  it.each([["mm",5.08,"0.200"],["inch",0.2,"0.200"],["in",0.2,"0.200"],
    ["cm",5.08,undefined],["inch",-1,undefined],["inch",NaN,undefined]] as [string,number,string|undefined][])(
    "reads reference ET in %s separately from rainfall", (unit,amount,expected)=>{
      const result=parseDays({
        daily_units:{temperature_2m_min:"°F",temperature_2m_max:"°F",wind_gusts_10m_max:"mph",
          precipitation_sum:"in",et0_fao_evapotranspiration:unit},
        daily:{time:[now],temperature_2m_min:[46],temperature_2m_max:[78],precipitation_sum:[0.02],
          wind_gusts_10m_max:[6],et0_fao_evapotranspiration:[amount]},
      },now);
      expect(result[0].referenceInches?.toFixed(3)).toBe(expected);
      expect(result[0].rain).toBe(0.02);
    });
  it("does not credit projected rain or include tomorrow’s loss in the runtime",()=>{
    const r=irrigation(now,weather,zone,"dry",0);
    expect(r.minutes).toBe(24);
    expect(r.remaining).toBeCloseTo(0.16);
    expect(r.days.map(d=>d.date)).toEqual([now,"2027-01-01","2027-01-02"]);
    expect(r.days[2].demand).toBeNull();
    expect(irrigation(now,weather,zone,"dry",0.08).minutes).toBe(12);
    for(const n of [0.16,1,null,NaN,-1]) expect(irrigation(now,weather,zone,"dry",n).minutes).toBeNull();
  });
  it("withholds runtimes for wet soil, stale days, covered growing and missing calibrations",()=>{
    for(const m of ["moist","wet","unchecked"] as const)expect(irrigation(now,weather,zone,m,0).minutes).toBeNull();
    expect(irrigation("2027-01-02",weather,zone,"dry",0).minutes).toBeNull();
    for(const site of ["press","greenhouse"] as const)
      expect(irrigation(now,weather,{...zone,site},"dry",0).minutes).toBeNull();
    for(const patch of [{rate:0},{rate:0.0001},{coefficient:null},{efficiency:101},{efficiency:null},{rate:null}])
      expect(irrigation(now,weather,{...zone,...patch},"dry",0).minutes).toBeNull();
    for(const patch of [{referenceInches:undefined},{low:32},{rain:0.25}])
      expect(irrigation(now,[{town:"Yountville",days:[{...day,...patch}]}],zone,"dry",0).minutes).toBeNull();
  });
  it("limits settings and stores calibration only",()=>{
    expect(zones([{...zone,water:10,moisture:"dry"}])).toEqual([zone]);
    expect(zones([zone,{...zone,name:"BASIL"}])).toBeNull();
    for(const patch of [{name:" "},{site:"unexpected"},{site:"greenhouse"},{coefficient:"1"},{rate:Infinity}])
      expect(zones([{...zone,...patch}])).toBeNull();
  });
});

const mock=vi.hoisted(()=>({gate:vi.fn(),preview:vi.fn(),save:vi.fn(),client:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({})}));
vi.mock("@/lib/api-auth",()=>({requireAdmin:mock.gate}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:mock.client}));
vi.mock("@/lib/operations/preview",()=>({previewOnly:mock.preview}));
vi.mock("@/lib/operations/planning-setting-server",()=>({savePlanningSetting:mock.save}));
import {POST} from "@/app/api/admin/operations/irrigation/route";
const post=(next:Zone[],origin="https://example.org")=>POST(new Request("https://example.org/api/admin/operations/irrigation",{
  method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify({farm:"fake",before:null,next})}));

it("keeps unauthorized, simulated and conflicting zone changes out of saved settings",async()=>{
  mock.gate.mockResolvedValueOnce({ok:false,response:new Response(null,{status:403})})
    .mockResolvedValue({ok:true,user:{id:"owner"}});
  mock.preview.mockReturnValueOnce(true).mockReturnValue(false);
  const db={from:()=>({select:()=>({single:()=>({data:{id:"farm"}})})})};
  mock.client.mockReturnValue(db);
  expect((await post([zone])).status).toBe(403);
  expect((await post([zone])).status).toBe(403);
  expect((await post([zone],"https://other.test")).status).toBe(403);
  expect((await post([])).status).toBe(400);
  expect(mock.client).not.toHaveBeenCalled();
  mock.save.mockResolvedValueOnce(false).mockResolvedValue(true);
  expect((await post([zone])).status).toBe(409);
  expect((await post([zone])).status).toBe(200);
  expect(mock.save).toHaveBeenCalledWith(db,"farm",zoneKey,null,[zone]);
});
