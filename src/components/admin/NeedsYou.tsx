import Link from "next/link";
import type { TodayLine } from "@/lib/today";

/** The Today page's list of what is waiting, each line a link to where it is done. */
export function NeedsYou({ lines }: { lines: TodayLine[] }) {
  return (
    <section className="card overflow-hidden" aria-label="Needs you">
      <p className="px-4 pt-4 text-xs font-bold uppercase tracking-wider text-farm-muted">Needs you</p>
      {lines.length === 0 ? (
        <p className="px-4 py-4 text-sm text-farm-muted">Nothing is waiting on you.</p>
      ) : (
        <ul className="mt-2 divide-y divide-farm-dark/5">
          {lines.map((line) => (
            <li key={line.key}>
              <Link href={line.href} className="flex items-center justify-between gap-3 px-4 py-3 min-h-[48px]">
                <span className={`text-sm leading-snug ${line.tone === "warn" ? "text-amber-800 font-medium" : "text-farm-dark"}`}>
                  {line.text}
                </span>
                <span className="text-farm-muted/60 flex-shrink-0" aria-hidden="true">›</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
