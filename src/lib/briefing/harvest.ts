import { sites } from "@/lib/operations/places";
import { weatherAdvice, type WeatherFlag } from "@/lib/operations/weather";
import { balances, type PlanningData } from "@/lib/planning/plan";
import { readiness } from "@/lib/planning/readiness";
import { amount, type Alert } from "./alerts";

// Field checks use the remaining work on the harvest sheet, not the original
// volume ordered. Full historical demand still belongs to Farm planning.
export function harvestDesk(data: PlanningData) {
  const alerts: Alert[] = [];
  const weatherChecks = new Map<string, {
    day: string; site: string; town: string; flags: Set<WeatherFlag>; names: Set<string>;
  }>();
  let incompleteWeather = false;
  for (const row of balances(data, 0)) {
    if (!row.bookings.length) continue;
    const { deadline, weather } = readiness(data, row);
    if (weather.known < weather.expected) incompleteWeather = true;
    // A site warning applies to all crops and packs exposed on that date.
    // Display one check, even when several kitchens requested multiple packs.
    for (const a of weather.alerts) {
      const id = "weather/" + a.site + "/" + a.day;
      const check = weatherChecks.get(id) ?? {
        day: a.day, site: sites[a.site], town: a.town, flags: new Set<WeatherFlag>(), names: new Set<string>(),
      };
      check.flags.add(a.flag);
      check.names.add(row.item.name);
      weatherChecks.set(id, check);
    }
    if (!deadline || deadline.gap === 0) continue;
    const { gap, required, day, kitchens } = deadline;
    const names = kitchens.map(k => data.kitchens[k] || k).join(", ");
    const unit = row.unit.toUpperCase();
    const booked = amount(required) + " " + unit + " left to pick through this date.";
    alerts.push({ id: "risk/" + row.id, day, area: "Harvest", title: row.item.name + " · " + names,
      label: gap == null ? "Count in field" : "Possible shortage",
      detail: booked + (gap == null ? " Supply unknown." : " Estimated gap of " + amount(gap) + " " + unit + ". Check stock before cutting."),
      check: gap != null, action: "Review demand", href: "/admin/planning" });
  }
  for (const [id, check] of weatherChecks) {
    const label = [...check.flags].map(f => weatherAdvice[f].title).join(" · ");
    alerts.push({ id, day: check.day, area: "Harvest", title: check.site + " · " + check.town,
      label, check: true, detail: "Recheck harvest timing for " + [...check.names].sort().join(", ") +
        ". Open-Meteo forecast. Estimated quantities are unchanged.",
      action: "Check timing", href: "/admin/planning" });
  }
  return { alerts, skipped: data.skipped, incompleteWeather };
}
