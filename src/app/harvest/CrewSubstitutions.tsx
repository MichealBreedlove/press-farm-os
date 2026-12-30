import type { CrewSubstitution } from "@/lib/harvest";
import type { HarvestLang } from "@/lib/i18n/harvest";

export function CrewSubstitutions({ notes, lang }: { notes: CrewSubstitution[]; lang: HarvestLang }) {
  if (!notes.length) return null;
  const es = lang === "es";
  const heading = es ? "Sustituciones registradas" : "Recorded substitutions";
  return <section lang={lang} aria-label={heading}
    className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950 [overflow-wrap:anywhere]">
    <h2 className="font-semibold">{heading}</h2>
    <p className="mt-0.5 text-xs">{es ? "Solo para consulta. Los sustitutos no se suman al total de cosecha."
      : "For reference only. Substitutes are excluded from harvest totals."}</p>
    <ul className="mt-2 divide-y divide-amber-900/10">
      {notes.map(note => (
        <li key={note.id} className="py-1.5 last:pb-0">
          <strong>{note.kitchen}</strong>
          {note.crop && <> · {note.crop}</>}
          {note.filled != null && note.requested != null &&
            <span className="tabular-nums"> · {note.filled} {es ? "de" : "of"} {note.requested} {note.unit}</span>}
          <span className="block">{es ? "Sustituto" : "Substitute"} · <strong>{note.replacement}</strong>
            {note.amount != null && <span className="tabular-nums"> · {note.amount} {note.replacementUnit}</span>}
          </span>
        </li>
      ))}
    </ul>
  </section>;
}
