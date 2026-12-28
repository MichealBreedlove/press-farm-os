import { addDaysISO } from "@/lib/utils";

/**
 * When a task is due: a day, any time in a week, or by the end of a month
 * (farm_tasks.due_kind, migration 130). `due_date` is always the LAST day the
 * task is on time, so "late" is `due_date < today` for every kind.
 *
 * Pure — tested in tests/lib/tasks/due.test.ts.
 */
export type DueKind = "day" | "week" | "month";
export type Due = { due_date: string; due_kind?: string | null };
type Lang = "en" | "es";

/** Micheal's work week starts on Thursday (0 = Sunday). */
export const TASK_WEEK_START = 4;

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

export function dueKind(t: { due_kind?: string | null }): DueKind {
  return t.due_kind === "week" || t.due_kind === "month" ? t.due_kind : "day";
}

/** The last on-time day of the day / week / month that `date` falls in. */
export function dueEnd(kind: DueKind, date: string): string {
  if (kind === "week") return addDaysISO(date, 6 - ((at(date).getUTCDay() - TASK_WEEK_START + 7) % 7));
  if (kind === "month") {
    const [y, m] = date.split("-").map(Number);
    return new Date(Date.UTC(y!, m!, 0, 12)).toISOString().slice(0, 10);
  }
  return date;
}

/** First day the task belongs on the to-do list (the database's `starts_on`). */
export function dueStart(t: Due): string {
  const kind = dueKind(t);
  if (kind === "week") return addDaysISO(t.due_date, -6);
  if (kind === "month") return `${t.due_date.slice(0, 7)}-01`;
  return t.due_date;
}

/** The week / month after this one, counted from today when it is running or already late. */
export function nextWindow(t: Due, today: string): string {
  const kind = dueKind(t);
  const end = dueEnd(kind, t.due_date > today ? t.due_date : today);
  return dueEnd(kind, addDaysISO(end, 1));
}

/** What a form sends, checked and moved to the window's last day. Null = not a real date or kind. */
export function parseDue(date: unknown, kind: unknown): { due_date: string; due_kind: DueKind } | null {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = at(date);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return null;
  if (kind !== undefined && kind !== null && kind !== "day" && kind !== "week" && kind !== "month") return null;
  const k = kind ?? "day";
  return { due_date: dueEnd(k, date), due_kind: k };
}

/** Scheduled work keeps exact dates: the generators and the planting calendar count from them. */
export function canUseWindow(task: { source: string; planting_id?: string | null }): boolean {
  return !task.planting_id && (task.source === "manual" || task.source === "inbox-confirmed");
}

const short = (iso: string, lang: Lang) =>
  at(iso).toLocaleDateString(lang === "es" ? "es-MX" : "en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Dec 31 – Jan 6" */
export function weekRange(end: string, lang: Lang = "en"): string {
  return `${short(addDaysISO(end, -6), lang)} – ${short(end, lang)}`;
}

/** "Week of Dec 31 – Jan 6", "By the end of January"; null for a plain day. */
export function windowLabel(t: Due, lang: Lang = "en"): string | null {
  const kind = dueKind(t);
  if (kind === "week") return `${lang === "es" ? "Semana del" : "Week of"} ${weekRange(t.due_date, lang)}`;
  if (kind === "month") {
    const month = at(t.due_date).toLocaleDateString(lang === "es" ? "es-MX" : "en-US", { month: "long", timeZone: "UTC" });
    return lang === "es" ? `Antes de que termine ${month}` : `By the end of ${month}`;
  }
  return null;
}

/** Tasks under one heading each: a day, a week or a month, earliest start first. */
export function groupByDue<T extends Due>(tasks: readonly T[]): { key: string; due: T; tasks: T[] }[] {
  const groups = new Map<string, { key: string; due: T; tasks: T[] }>();
  for (const t of tasks) {
    const key = `${dueStart(t)}:${t.due_date}`;
    const g = groups.get(key);
    if (g) g.tasks.push(t);
    else groups.set(key, { key, due: t, tasks: [t] });
  }
  return Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key));
}
