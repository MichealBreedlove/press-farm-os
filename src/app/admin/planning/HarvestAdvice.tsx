import { weatherAdvice } from "@/lib/operations/weather";
import { sites } from "@/lib/operations/places";
import type { Balance, PlanningData } from "@/lib/planning/plan";
import { readiness } from "@/lib/planning/readiness";
import { day, qty } from "./format";

export default function HarvestAdvice({ data, row, names }: {
  data: PlanningData; row: Balance; names: Record<string, string>;
}) {
  const { deadline, additional, history, yieldEvidence, weather } = readiness(data, row);
  const { total, measured, reference } = yieldEvidence;
  const unit = row.unit.toUpperCase();
  const amount = (n: number) => qty(n) + " " + unit;
  const available = deadline?.available;
  const gap = deadline?.gap ?? 0;
  const alert = weather.alerts[0];
  const unknown = row.supply == null || !total;
  const caution = unknown || gap > 0 || weather.known < weather.expected || !!alert || row.reasons.length > 0 || data.skipped > 0;
  const basis = unknown ? "Check supply" :
    !measured ? "Recipe estimate" : measured < total ? "Mixed yield sources" : "Measured history";
  return <div className={"mb-3 rounded-xl px-3 pt-3 " + (caution ? "bg-amber-50 text-amber-950" : "bg-emerald-50 text-emerald-950")}>
    {deadline ? <>
      <p className="font-semibold">{gap > 0
        ? "Possible gap by " + day(deadline.day) + " · " + amount(gap)
        : "Verify " + amount(deadline.required) + " by " + day(deadline.day)}</p>
      <p className="mt-1">{available == null ? "Check the field or trays first." :
        amount(deadline.required) + " ordered through that date. This week’s estimated harvest by then is " +
        amount(available) + (deadline.wholePacks ? " in full packs." : ".")}
        {" "}Confirm timing with {deadline.kitchens.map(k => names[k] ?? k).join(", ")}.</p>
    </> : <p className="font-semibold">{row.need ? "Forecast only" : "No orders listed for this pack"}</p>}
    {additional > 0 && <p className="mt-1">Ask chefs before picking the additional {amount(additional)} in the forecast.</p>}
    {alert && <p className="mt-1 font-semibold">{day(alert.day)} · {weatherAdvice[alert.flag].title} at {sites[alert.site]}.
      {" "}Recheck the picking window.{weather.alerts.length > 1 && " More weather checks below."}</p>}
    {weather.known < weather.expected && <p className="mt-1">Some outdoor conditions are unavailable. Check the beds.</p>}
    <details>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Why this plan? · {basis}</summary>
      <div className="space-y-2 pb-3">
        {data.packHistory && <p>{history
          ? "Regular orders across kitchens for this pack totaled " + amount(history.quantity) + " over " + history.weeks +
            " of the past 8 weeks. Last ordered " + day(history.last) + "." +
            (history.short ? " Includes " + amount(history.short) + " recorded as shortages." : "")
          : "No regular orders for this pack in the last 8 weeks."} Events count only when booked.</p>}
        {unknown ? <p>There is no reliable quantity for this pack yet.</p> :
          <p>{row.measured ? "Median of " + row.measured.plantings + " finished plantings at this site · " +
            amount(row.measured.perFoot) + " per row foot." : measured
            ? measured + " of " + total + " harvest sources use measured yields from matching finished plantings."
            : "Uses the configured field or tray yield."}</p>}
        {!unknown && reference && <p>Compare with the median of {reference.plantings} matching finished plantings
          at this site · {amount(reference.perFoot)} per row foot. The configured rate stays in use.</p>}
        {deadline && <p>Counts start with this week’s harvest. Check earlier stock, pack sizes and delivery times separately.</p>}
        {!!weather.expected && <p>Open-Meteo · Outdoor harvest dates in the next three days only. Weather prompts a check and never changes the amounts.</p>}
        {weather.alerts.map(a => <p key={[a.day, a.site, a.flag].join("/")}>
          <b>{day(a.day)} · {a.town} · {sites[a.site]} · {weatherAdvice[a.flag].title}</b> {weatherAdvice[a.flag].action}
        </p>)}
      </div>
    </details>
  </div>;
}
