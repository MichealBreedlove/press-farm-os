import { addDays } from "@/lib/forecasting/dates";

export type WeatherDay = { day: string; low: number; high: number; rain: number; gust: number; referenceInches?: number };
export type Outlook = { town: string; days: WeatherDay[] };
export type WeatherFlag = "cold" | "heat" | "rain" | "wind";

export const weatherAdvice: Record<WeatherFlag, { title: string; action: string }> = {
  cold: { title: "Frost watch", action: "Check tender crops, covers and greenhouse minimums before dark. Review transplant timing." },
  heat: { title: "Heat watch", action: "Check soil early. Inspect shade, irrigation and greenhouse ventilation before the afternoon." },
  rain: { title: "Rain expected", action: "Check root-zone moisture before watering. Reduce or skip a cycle only if beds are already wet." },
  wind: { title: "Gusts expected", action: "Check trellises and covers before gusts arrive. Review outdoor transplanting." },
};

// Planning reminders only. These are attention thresholds, not crop-specific watering instructions.
export function flags(d: WeatherDay): WeatherFlag[] {
  const found: WeatherFlag[] = [];
  if (d.low <= 36) found.push("cold");
  if (d.high >= 90) found.push("heat");
  if (d.rain >= 0.25) found.push("rain");
  if (d.gust >= 25) found.push("wind");
  return found;
}

type Payload = {
  daily?: { time?: string[]; temperature_2m_min?: number[]; temperature_2m_max?: number[];
    precipitation_sum?: number[]; et0_fao_evapotranspiration?: number[]; wind_gusts_10m_max?: number[] };
  daily_units?: Record<string,string>;
};

export function parseDays(payload: Payload, today: string): WeatherDay[] {
  const d = payload?.daily;
  const u = payload?.daily_units;
  if (!d || !Array.isArray(d.time) || u?.temperature_2m_min !== "°F" ||
      u.temperature_2m_max !== "°F" || !["inch","in"].includes(u.precipitation_sum) ||
      !["mp/h","mph"].includes(u.wind_gusts_10m_max)) return [];
  const result: WeatherDay[] = [];
  for (let n = 0; n < 3; n++) {
    const day = addDays(today,n);
    const i = d.time.indexOf(day);
    if (i < 0) continue;
    const low = d.temperature_2m_min?.[i], high = d.temperature_2m_max?.[i];
    const rain = d.precipitation_sum?.[i], gust = d.wind_gusts_10m_max?.[i];
    if (low == null || high == null || rain == null || gust == null ||
      ![low,high,rain,gust].every(Number.isFinite) || high < low || rain < 0 || gust < 0) continue;
    const et = d.et0_fao_evapotranspiration?.[i];
    const scale = u.et0_fao_evapotranspiration === "mm" ? 1/25.4 :
      ["inch","in"].includes(u.et0_fao_evapotranspiration) ? 1 : null;
    // Open-Meteo may use a different unit for reference ET than for precipitation.
    const referenceInches = scale && typeof et==="number" && Number.isFinite(et) && et>=0 ? et*scale : null;
    result.push({ day, low, high, rain, gust, ...(referenceInches!==null && {referenceInches}) });
  }
  return result;
}

export function weatherFor(site: string, outlooks: Outlook[]) {
  if (site === "all") return outlooks;
  if (site === "unplaced" || site === "greenhouse") return [];
  return outlooks.filter(w => w.town === (site === "farm" ? "Yountville" : "St. Helena"));
}
