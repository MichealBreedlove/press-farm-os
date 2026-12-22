import { flags, weatherAdvice, weatherFor, type Outlook } from "@/lib/operations/weather";
import { formatDateShort } from "@/lib/utils";

export default function OutlookPanel({ weather, site, today }: { weather: Outlook[]; site: string; today: string }) {
  const places = weatherFor(site, weather);
  if (site === "unplaced") return null;
  if (site === "greenhouse") return (
    <p className="rounded-2xl border bg-white p-4">Check the greenhouse thermometer, ventilation and growing medium. Outdoor forecasts cannot measure conditions inside.</p>
  );
  return <section aria-label="Weather checks" className="space-y-3">
    <h2 className="text-xl font-semibold">Next three days</h2>
    <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]">
      {!places.length && <p role="status">Weather unavailable. Check local conditions.</p>}
      {places.map(({ town, days }) => {
        const warnings = [...new Set(days.flatMap(flags))];
        return <article key={town} className="rounded-2xl border border-stone-200 bg-white p-4">
          <h3 className="mb-2 text-base font-bold">{town} · Outdoors</h3>
          {days.length < 3 && <p className="mb-2 font-medium text-amber-900">Forecast incomplete. Check local conditions.</p>}
          {days.map(d => <div key={d.day} className="flex flex-wrap justify-between gap-x-2 border-t border-stone-100 py-2 tabular-nums">
            <strong>{d.day === today ? "Today" : formatDateShort(d.day)}</strong>
            <span>{Math.round(d.low)}–{Math.round(d.high)}°F · {d.rain.toFixed(2)} in · {Math.round(d.gust)} mph gusts</span>
          </div>)}
          {warnings.map(flag => <div key={flag} className="mt-2 rounded-xl bg-amber-50 p-3 text-amber-950">
            <strong>{weatherAdvice[flag].title} · {days.filter(d => flags(d).includes(flag))
              .map(d => d.day === today ? "Today" : formatDateShort(d.day)).join(", ")}</strong>
            <p>{weatherAdvice[flag].action}</p>
          </div>)}
        </article>;
      })}
    </div>
    <p className="text-stone-600">Outdoor forecasts by <a className="font-semibold underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>. Check conditions on site. Irrigation stays under your control.</p>
  </section>;
}
