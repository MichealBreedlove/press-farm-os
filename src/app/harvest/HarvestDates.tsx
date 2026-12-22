import Link from "next/link";
import { HARVEST_STRINGS, formatHarvestDate, type HarvestLang } from "@/lib/i18n/harvest";
import { cn } from "@/lib/utils";

interface Props {
  today: string;
  date: string;
  dates: string[];
  orderDates: string[];
  lang: HarvestLang;
  invalidDate: boolean;
}

const href = (day: string) => "/harvest?tab=harvest&date=" + day;

export function HarvestDates({ today, date, dates, orderDates, lang, invalidDate }: Props) {
  const t = HARVEST_STRINGS[lang];
  const orders = new Set(orderDates);
  const next = orderDates.find(d => d > date && d >= today);
  const label = (day: string) => formatHarvestDate(day,lang) +
    (day.slice(0,4) === today.slice(0,4) ? "" : " " + day.slice(0,4));

  // Keep the selected date visible on small phones even for a distant event.
  const visible = new Set(dates.slice(0,8));
  visible.add(date);
  const more = dates.filter(d => !visible.has(d));
  function choices(days: string[]) {
    return <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {days.map(d => {
        const current = d === date && !invalidDate;
        const ordered = orders.has(d);
        const short = new Date(d + "T12:00:00Z").toLocaleDateString(lang === "es" ? "es-MX" : "en-US", {
          timeZone:"UTC", month:"short", day:"numeric",
          ...(d.slice(0,4) !== today.slice(0,4) ? { year:"numeric" } : {}),
        });
        return <Link key={d} href={href(d)} prefetch={false} aria-current={current ? "date" : undefined}
          aria-label={[d === today && t.taskToday,label(d),ordered && t.showOrder].filter(Boolean).join(" · ")}
          className={cn("flex min-h-[60px] min-w-0 flex-col items-center justify-center rounded-xl border px-1 py-1 text-center text-sm leading-tight focus-visible:ring-2 focus-visible:ring-farm-green",
            current ? "border-farm-green bg-farm-green text-white" :
            ordered ? "border-farm-green bg-farm-green-light text-farm-green-dark" : "border-stone-200 bg-white text-stone-700")}>
          <span className="font-semibold capitalize">{d === today ? t.taskToday : new Date(d + "T12:00:00Z").toLocaleDateString(lang === "es" ? "es-MX" : "en-US", { timeZone:"UTC", weekday:"short" })}</span>
          <span className="mt-0.5 text-xs">{short}</span>
          {ordered && <strong className="mt-1 text-xs">{t.showOrder}</strong>}
        </Link>;
      })}
    </div>;
  }
  return <nav aria-label={t.forDate} className="space-y-3">
    {invalidDate ? <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950">{t.badDate}</p> :
      <h2 className="text-base font-semibold text-farm-dark" aria-live="polite">
        <span className="mr-1 font-normal text-stone-600">{t.forDate}</span>{" "}
        <time dateTime={date}>{label(date)}</time>
      </h2>}
    {next && <Link href={href(next)} prefetch={false}
      className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-farm-green/25 bg-farm-green-light px-3 py-2 text-sm text-farm-green-dark">
      <span>{t.nextOrder} · <strong>{label(next)}</strong></span>
      <span aria-hidden="true" className="text-xl">→</span>
    </Link>}
    {choices(dates.filter(d => visible.has(d)))}
    {!!more.length && <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-farm-green-dark">{t.moreDates} ({more.length})</summary>
      {choices(more)}
    </details>}
  </nav>;
}
