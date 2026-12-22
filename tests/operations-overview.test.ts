import { afterEach, describe, expect, it, vi } from "vitest";
import { byPlace, boxSite, fieldLabel } from "@/lib/operations/places";
import { flags, parseDays, weatherFor } from "@/lib/operations/weather";
import { loadWeather } from "@/lib/operations/weather-server";
import { workAlerts } from "@/lib/operations/alerts";
import { previewOnly } from "@/lib/operations/preview";
import { demoPlant } from "./operations-crew-fixture";

const today = "2026-12-31";
const payload = () => ({
  daily_units:{temperature_2m_min:"°F",temperature_2m_max:"°F",precipitation_sum:"inch",wind_gusts_10m_max:"mp/h"},
  daily:{time:["2026-12-30",today,"2027-01-01","2027-01-02"],temperature_2m_min:[35,36,50,51],
    temperature_2m_max:[88,89,90,89],precipitation_sum:[0,0.25,0.24,0],wind_gusts_10m_max:[5,25,24,10]},
});
afterEach(() => {vi.unstubAllGlobals(); vi.unstubAllEnvs();});

describe("Outdoor checks", () => {
  it("aligns Pacific dates across a cached midnight and checks thresholds inclusively", () => {
    const days = parseDays(payload(),today);
    expect(days.map(d => d.day)).toEqual([today,"2027-01-01","2027-01-02"]);
    expect(days.map(flags)).toEqual([["cold","rain","wind"],["heat"],[]]);
  });
  it("does not report false weather when data is corrupt or units changed", () => {
    const p = payload();
    p.daily.precipitation_sum[1] = null as unknown as number;
    p.daily.temperature_2m_min[2] = 100;
    p.daily.wind_gusts_10m_max[3] = NaN;
    expect(parseDays(p,today)).toEqual([]);
    const metric = payload();
    metric.daily_units.precipitation_sum = "mm";
    expect(parseDays(metric,today)).toEqual([]);
  });
  it("keeps the other town usable and does not infer indoor conditions", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("outage"))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload())));
    vi.stubGlobal("fetch",fetcher);
    const outlooks = await loadWeather(today);
    expect(weatherFor("farm",outlooks)[0].days).toEqual([]);
    expect(weatherFor("press",outlooks)[0].days).toHaveLength(3);
    expect(weatherFor("understudy",outlooks)[0].town).toBe("St. Helena");
    expect(weatherFor("greenhouse",outlooks)).toEqual([]);
    expect(weatherFor("unplaced",outlooks)).toEqual([]);
    expect(new URL(fetcher.mock.calls[0][0]).searchParams.get("timezone")).toBe("America/Los_Angeles");
  });
});

describe("Growing locations", () => {
  it("uses the site before landmarks and preserves unknowns", () => {
    expect(boxSite("Under-Study, behind PRESS")).toBe("understudy");
    expect(boxSite("PRESS patio")).toBe("press");
    expect(boxSite("Next to PRESS")).toBe("unplaced");
    expect(boxSite(null)).toBe("unplaced");
  });
  it("keeps the seven-day window, planned, invalid and expired dates separate", () => {
    const plant = { ...demoPlant(today), location_place:"farm" as const, status:"growing" };
    const data = { fields:[plant,{...plant,harvest_end:null},{...plant,status:"planned"},
      {...plant,harvest_start:"2026-11-01",harvest_end:"2026-12-30"},{...plant,harvest_start:"2027-01-07"},
      {...plant,harvest_start:"2027-01-06"},{...plant,location_place:null,harvest_end:"2026-11-01"}],
      boxes:[{id:"a",name:"A",location:"Understudy by PRESS"}],boxCrops:[],trays:[{status:"light",location:"A"}] };
    const field = byPlace(data,"farm",today);
    expect(field.inWindow).toHaveLength(2);
    expect(field.missing).toHaveLength(1);
    expect(field.past).toHaveLength(1);
    expect(fieldLabel(field.fields[0])).toContain("3");
    expect(field.trays).toHaveLength(0);
    expect(byPlace(data,"greenhouse",today).trays).toHaveLength(1);
    expect(byPlace(data,"press",today).boxes).toHaveLength(0);
    expect(byPlace(data,"understudy",today).boxes).toHaveLength(1);
    expect(byPlace(data,"unplaced",today).missing).toHaveLength(1);
  });
});

describe("Work notices", () => {
  const task = {priority:2,assignee_ids:["me","pat"],due_date:today};
  it("filters another person's tasks and distinguishes shared and urgent", () => {
    const urgent = {...task,priority:1,assignee_ids:[]};
    const rows = [task,{...task,due_date:"2027-01-01"},{...task,due_date:"2026-12-30"},
      {...task,priority:1,assignee_ids:["pat"]},urgent];
    expect(workAlerts(rows,"me",today)).toEqual({first:urgent,late:1,urgent:1,assigned:2,shared:1,tomorrow:1});
    expect(rows[0]).toBe(task);
    expect(workAlerts([task],"other",today).first).toBeUndefined();
  });
  it("shows tomorrow only when nothing is due", () => {
    const next = {...task,due_date:"2027-01-01",priority:1};
    expect(workAlerts([task,next],"me",today).first).toBe(task);
    expect(workAlerts([next],"me",today).first).toBe(next);
  });
  it("requires an explicit production deployment to opt in to operational writes", () => {
    for (const value of [undefined,"preview","development","production"]) {
      vi.stubEnv("VERCEL_ENV",value);
      expect(previewOnly()).toBe(value !== "production");
    }
  });
});
