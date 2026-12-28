import Image from "next/image";
import Link from "next/link";
import { ArrowDown, BookOpen, MapPin } from "lucide-react";
import { formatHarvestDate, HARVEST_STRINGS } from "@/lib/i18n/harvest";
import type { BoardTask } from "@/lib/tasks/board";
import { crewDay, packLabel } from "@/lib/tasks/crew-day";
import { dueStart, windowLabel } from "@/lib/tasks/due";
import { localizeTaskTitle } from "@/lib/tasks/localize";
import { formatLocation, PLACE_LABELS } from "@/lib/tasks/location";

type Language = "en" | "es" | "both";

function label(lang: Language, en: string, es: string) {
  if (lang === "es") return es;
  if (lang === "en" || en === es) return en;
  return <>{en}<span className="block font-normal" lang="es">{es}</span></>;
}

export function CropUnit({ task, lang }: { task: BoardTask; lang: Language }) {
  const en = packLabel(task, "en");
  const es = packLabel(task, "es");
  return en && es ? <p className="text-sm font-semibold text-farm-green-dark">{label(lang, en, es)}</p> : null;
}

/** Personal shortcuts only. The existing task card remains the single place
 * to read instructions and confirm completion or undo it. */
export function CrewToday({ rows, today, me, lang }: {
  rows: BoardTask[]; today: string; me: string; lang: Language;
}) {
  const { first, assigned, shared, urgent, late, tomorrow, sites } = crewDay(rows, me, today);
  const language = lang === "es" ? "es" : "en";
  const strings = HARVEST_STRINGS[language];
  const say = (en: string, es: string) => label(lang, en, es);
  const photo = first?.photo_urls[0] || first?.crop?.photo;
  const tomorrowFirst = !!first && dueStart(first) > today;
  return (
    <section aria-labelledby="my-day-title" className="card p-4 space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap justify-between items-start gap-1">
        <h2 id="my-day-title" className="text-xl font-bold text-farm-dark">{say("My day", "Mi día")}</h2>
        <time dateTime={today} className="text-sm text-farm-muted capitalize">{say(formatHarvestDate(today,"en"), formatHarvestDate(today,"es"))}</time>
      </div>
      <dl className="grid grid-cols-3 gap-1 text-center text-farm-dark">
        {[
          { key: "assigned", value: assigned, title: say("Assigned to me", "Para mí") },
          { key: "shared", value: shared, title: say("Anyone", "Cualquiera") },
          { key: "next", value: tomorrow, title: say("Tomorrow", "Mañana") },
        ].map(({ key, value, title }) => <div key={key} className="flex flex-col-reverse justify-end rounded-lg bg-farm-cream py-2 px-1">
          <dt className="text-xs font-semibold">{title}</dt>
          <dd className="tabular-nums font-bold text-2xl">{value}</dd>
        </div>)}
      </dl>
      {(urgent > 0 || late > 0) && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
        {say("Urgent " + urgent + " · Overdue " + late, "Urgentes " + urgent + " · Atrasadas " + late)}
      </p>}
      {first ? (
        <a href={"#crew-task-" + first.id} className="block space-y-2 rounded-xl border border-farm-green/25 p-3 hover:bg-farm-green-light focus-visible:ring-2 focus-visible:ring-farm-green">
          <p className="text-xs font-bold uppercase tracking-wide text-farm-green-dark">
            {tomorrowFirst ? say("For tomorrow", "Para mañana") : say("Start here", "Empiece aquí")}
          </p>
          <div className="flex gap-3 items-start">
            {photo && <Image src={photo} alt="" width={72} height={72} sizes="72px" className="h-[72px] w-[72px] shrink-0 rounded-xl object-cover" />}
            <div className="min-w-0 space-y-1">
              <p className="font-bold text-lg leading-tight">{say(localizeTaskTitle(first,"en"), localizeTaskTitle(first,"es"))}</p>
              <p className="flex items-start gap-1 text-sm">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/>
                <span>{say(formatLocation(first,"en") ?? HARVEST_STRINGS.en.taskWhereUnknown, formatLocation(first,"es") ?? HARVEST_STRINGS.es.taskWhereUnknown)}</span>
              </p>
              {windowLabel(first) && <p className="text-sm font-semibold">{say(windowLabel(first,"en")!, windowLabel(first,"es")!)}</p>}
              {first.due_time && <p className="text-sm font-semibold">{say("Due", "Hora límite")} {first.due_time.slice(0,5)}</p>}
              <CropUnit task={first} lang={lang} />
            </div>
          </div>
          <div className="min-h-[48px] flex items-center justify-center gap-2 rounded-lg bg-farm-green py-2 text-center font-semibold text-white">
            <span>{say("Open task", "Ver tarea")}</span><ArrowDown aria-hidden="true" className="h-4 w-4"/>
          </div>
        </a>
      ) : <p className="text-sm text-farm-muted">{say("No tasks listed for you today.", "No hay tareas para usted hoy.")}</p>}
      {sites.size > 1 && <nav aria-label={strings.taskWhere} className="flex flex-wrap gap-2">
        {Array.from(sites.entries()).map(([place, row]) => (
          <a key={place ?? "other"} href={"#crew-task-" + row.first.id}
            className="min-h-[48px] inline-flex items-center gap-2 rounded-lg border border-farm-dark/15 p-2 text-sm font-semibold hover:bg-farm-cream">
            <span>{place ? say(PLACE_LABELS.en[place],PLACE_LABELS.es[place]) : say("Other", "Otro lugar")}</span>
            <span className="text-farm-green-dark">{row.count}</span>
          </a>
        ))}
      </nav>}
      <Link href={"/practice?lang=" + language} prefetch={false} className="flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-farm-cream px-2 py-2 text-center text-sm font-semibold text-farm-green-dark">
        <BookOpen className="h-5 w-5 shrink-0" aria-hidden="true"/>
        <span>{say("Practice with a sample order", "Practicar con un pedido de ejemplo")}</span>
      </Link>
    </section>
  );
}
