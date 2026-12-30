import { FARM_TIMEZONE } from "@/lib/utils";
import { parseDays, type Outlook } from "./weather";

// The existing weather widget's farm point and the town of St. Helena (USGS GNIS 277588).
// Public outdoor coordinates only. Never send crop or employee data to the forecast provider.
const areas = [["Yountville", 38.4014,-122.3614], ["St. Helena",38.5052,-122.4703]] as const;
export async function loadWeather(today: string): Promise<Outlook[]> {
  return Promise.all(areas.map(async ([town,lat,lon]) => {
    const params = new URLSearchParams({
      latitude: String(lat), longitude: String(lon), timezone: FARM_TIMEZONE, forecast_days: "4",
      temperature_unit: "fahrenheit", precipitation_unit: "inch", wind_speed_unit: "mph",
      daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,et0_fao_evapotranspiration",
    });
    try {
      const options = { next: { revalidate: 1800 }, signal: AbortSignal.timeout(3500) };
      const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params, options);
      if (response.ok) return { town, days: parseDays(await response.json(), today) };
    } catch { /* Keep crew and stock usable during a weather outage. */ }
    return { town, days: [] };
  }));
}
