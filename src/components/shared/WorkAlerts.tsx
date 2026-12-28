import { workAlerts } from "@/lib/operations/alerts";
import type { BoardTask } from "@/lib/tasks/board";
import { dueStart } from "@/lib/tasks/due";
import { localizeTaskTitle } from "@/lib/tasks/localize";
import { formatLocation } from "@/lib/tasks/location";

export function WorkAlerts({ rows, today, me, lang }: {
  rows: BoardTask[]; today: string; me: string; lang: "en" | "es" | "both";
}) {
  const { first, assigned, shared, late, urgent, tomorrow } = workAlerts(rows, me, today);
  if (!first) return null;
  const languages = lang === "both" ? (["en","es"] as const) : [lang] as const;
  return <aside role="status" className={"space-y-2 rounded-xl p-3 text-sm [overflow-wrap:anywhere] " +
    (urgent || late ? "bg-amber-50 text-amber-950" : "bg-farm-green-light text-farm-green-dark")}>
    {languages.map(code => {
      const es = code === "es";
      const place = formatLocation(first, code);
      const title = dueStart(first) > today ? (es ? "Para mañana" : "For tomorrow")
        : (es ? "Primero" : "Start here");
      return <div key={code} lang={code}>
        <strong>{title} · {localizeTaskTitle(first,code)}{place && " · " + place}</strong>
        <p>{es ? "Pendientes para ti" : "Due for you"} {assigned} · {es ? "Para cualquiera" : "Anyone"} {shared} · {es ? "Mañana" : "Tomorrow"} {tomorrow}</p>
        {(!!late || !!urgent) && <p className="font-semibold">{es ? "Atrasadas" : "Overdue"} {late} · {es ? "Urgentes" : "Urgent"} {urgent}</p>}
      </div>;
    })}
  </aside>;
}
