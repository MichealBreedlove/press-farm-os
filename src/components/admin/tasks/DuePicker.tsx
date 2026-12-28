"use client";

import { addDaysISO, todayPacific } from "@/lib/utils";
import { dueEnd, weekRange, type DueKind } from "@/lib/tasks/due";

export interface DueValue {
  due_date: string;
  due_kind: DueKind;
}

const KINDS: { kind: DueKind; label: string }[] = [
  { kind: "day", label: "Specific day" },
  { kind: "week", label: "Week of" },
  { kind: "month", label: "By end of month" },
];

const field =
  "w-full min-h-[44px] text-sm px-3 py-2 border border-pf-master-gold/30 rounded-md focus:outline-none focus:ring-1 focus:ring-pf-master-gold bg-white";
const chip = (on: boolean) =>
  `min-h-[44px] px-3 rounded-md border text-sm font-medium transition-colors ${
    on ? "bg-farm-green text-white border-farm-green" : "bg-white text-farm-dark border-pf-master-gold/30 hover:bg-farm-cream"
  }`;

/** The next windows from today, plus the saved one when it is not among them. */
function windows(kind: "week" | "month", count: number, today: string, saved: string): string[] {
  const out: string[] = [];
  let end = dueEnd(kind, today);
  for (let i = 0; i < count; i++) {
    out.push(end);
    end = dueEnd(kind, addDaysISO(end, 1));
  }
  return saved && !out.includes(saved) ? [saved, ...out].sort() : out;
}

const monthName = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** When a task is due: a day, a week, or by the end of a month. */
export function DuePicker({
  value,
  onChange,
  label = "When",
  quickDays = false,
}: {
  value: DueValue;
  onChange: (next: DueValue) => void;
  label?: string;
  /** Today / Tomorrow buttons beside the date. */
  quickDays?: boolean;
}) {
  const today = todayPacific();
  const { due_kind: kind, due_date: date } = value;

  function pickKind(next: DueKind) {
    if (next === kind) return;
    // Start at the current day / week / month; a later day already picked is kept.
    const from = date > today && kind === "day" ? date : today;
    onChange({ due_kind: next, due_date: dueEnd(next, from) });
  }

  return (
    <div role="group" aria-label={label}>
      <span className="block text-[10px] tracking-[0.18em] uppercase text-pf-gold-700 font-medium mb-1">{label}</span>
      <div className="grid grid-cols-3 gap-2 mb-2">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" onClick={() => pickKind(k.kind)} aria-pressed={kind === k.kind} className={chip(kind === k.kind)}>
            {k.label}
          </button>
        ))}
      </div>
      {kind === "day" ? (
        <div className="flex gap-2">
          {quickDays &&
            [
              { label: "Today", iso: today },
              { label: "Tomorrow", iso: addDaysISO(today, 1) },
            ].map((o) => (
              <button key={o.iso} type="button" onClick={() => onChange({ due_kind: "day", due_date: o.iso })} aria-pressed={date === o.iso} className={chip(date === o.iso)}>
                {o.label}
              </button>
            ))}
          <input
            type="date"
            value={date}
            onChange={(e) => onChange({ due_kind: "day", due_date: e.target.value })}
            required
            aria-label="Due date"
            className={`${field} flex-1 min-w-0`}
          />
        </div>
      ) : (
        <select
          value={date}
          onChange={(e) => onChange({ due_kind: kind, due_date: e.target.value })}
          aria-label={kind === "week" ? "Which week" : "Which month"}
          className={field}
        >
          {windows(kind, kind === "week" ? 53 : 13, today, date).map((end) => {
            const isThis = end === dueEnd(kind, today);
            const isNext = end === dueEnd(kind, addDaysISO(dueEnd(kind, today), 1));
            const note = isThis ? `This ${kind} · ` : isNext ? `Next ${kind} · ` : "";
            const year = kind === "week" && end.slice(0, 4) !== today.slice(0, 4) ? `, ${end.slice(0, 4)}` : "";
            return (
              <option key={end} value={end}>
                {note}
                {kind === "week" ? weekRange(end) + year : monthName(end)}
              </option>
            );
          })}
        </select>
      )}
    </div>
  );
}
