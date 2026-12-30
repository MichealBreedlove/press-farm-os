import { addDaysISO } from "@/lib/utils";
import { csvCell } from "@/lib/planting-calendar/view";
import { fieldMoney, kitchens, reportPeriod, type Period, type PostedDelivery } from "./field";

export function closedWeek(today: string, offset = 0) {
  const weekday = new Date(today + "T12:00:00Z").getUTCDay();
  return reportPeriod(addDaysISO(today, -1 - ((weekday + 6) % 7) - offset * 7), "7");
}

export type WeeklyInput = {
  deliveries: (PostedDelivery & { closed_at: string | null; closed_by_name: string | null })[];
  expenses: { amount: number | null; category: string }[];
  shifts: { hours: number | null }[];
  lines: { is_shorted: boolean }[];
  tasks: { status: string; completed_at: string | null }[];
  harvests: { source: string }[];
};

// Store only aggregates. No receiver names, crew details, rates, notes or individual orders.
export function summarizeWeek(period: Period, input: WeeklyInput, generated: string) {
  const { deliveries, expenses, shifts, lines, tasks, harvests } = input;
  const money = fieldMoney(deliveries, expenses, shifts.map(s => ({ hours: s.hours, hourly_rate: null })));
  const due = tasks.filter(t => !["cancelled", "superseded"].includes(t.status));
  const finished = due.filter(t => t.status === "completed" && t.completed_at &&
    Date.parse(t.completed_at) < Date.parse(period.until));
  return {
    start: period.start, end: period.end, generated,
    totals: {
      value: money.value, expenses: money.cost, hours: money.hours,
      deliveries: deliveries.length,
      unsigned: deliveries.filter(d => !d.closed_at || !d.closed_by_name?.trim()).length,
      requested: lines.length, short: lines.filter(l => l.is_shorted).length,
      due: due.length, unfinished: due.length - finished.length,
      harvests: harvests.length,
    },
    kitchens: kitchens(deliveries)!.map(({ name, deliveries, value }) => ({ name, deliveries, value })),
  };
}

export type Weekly = ReturnType<typeof summarizeWeek>;
type Metric = keyof Weekly["totals"];
export const measures: [Metric, string, string][] = [
  ["value", "Posted delivery value", "USD"], ["expenses", "Ledger expenses", "USD"],
  ["hours", "Labor logged", "hr"], ["deliveries", "Posted deliveries", ""],
  ["unsigned", "Missing named receipt", ""], ["requested", "Order lines", ""],
  ["short", "Lines marked short", ""], ["due", "Tasks due", ""],
  ["unfinished", "No completion by Sunday", ""], ["harvests", "Field harvest entries", ""],
];
export const weeklyKey = (period: Period) => "mgmt_weekly_v1_" + period.start;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const amount = (n: number | null) => n === null || Number.isFinite(n);

export function parseWeek(raw: string | null, period: Period): Weekly | null {
  try {
    const w = JSON.parse(raw ?? "") as Weekly;
    if (w.start !== period.start || w.end !== period.end || typeof w.generated !== "string" ||
        !(Date.parse(w.generated) >= Date.parse(period.until) && Number.isFinite(Date.parse(w.generated))) ||
        !measures.every(([key,, unit]) => unit ? amount(w.totals[key]) : count(w.totals[key]!)) ||
        w.totals.unsigned > w.totals.deliveries || w.totals.short > w.totals.requested ||
        w.totals.unfinished > w.totals.due ||
        !Array.isArray(w.kitchens) || !w.kitchens.every(k =>
          typeof k.name === "string" && count(k.deliveries) && amount(k.value)) ||
        w.kitchens.reduce((sum, k) => sum + k.deliveries, 0) !== w.totals.deliveries) return null;
    return w;
  } catch {
    return null;
  }
}

export function compareWeeks(current: Weekly, prior: Weekly) {
  return measures.map(([key, label, unit]) => {
    const a = current.totals[key], b = prior.totals[key];
    return { key, label, unit, a, b, delta: a == null || b == null ? null : Math.round((a - b) * 100) / 100 };
  });
}

export function followUp({ totals: t, end }: Weekly) {
  const actions: { label: string; href: string }[] = [];
  if (t.short) actions.push({ label: "Review shortages on " + t.short + (t.short === 1 ? " order line" : " order lines"),
    href: "/admin/reports/operations?period=" + end.slice(0, 7) });
  if (t.unsigned) actions.push({ label: "Check " + t.unsigned + (t.unsigned === 1 ? " delivery" : " deliveries") + " missing a named receipt", href: "/admin/deliveries" });
  if (t.unfinished) actions.push({ label: "Check completion of " + t.unfinished + (t.unfinished === 1 ? " task" : " tasks") + " due that week", href: "/admin/tasks" });
  if (t.expenses === null) actions.push({ label: "Check missing or incomplete expense records", href: "/admin/expenses" });
  if (t.deliveries && t.value === null) actions.push({ label: "Check incomplete delivery values", href: "/admin/deliveries" });
  return actions;
}

export function weeklyCsv(current: Weekly, prior: Weekly) {
  const rows = [
    ["Pacific week starting", "Unit", current.start, prior.start, "Change"],
    ["Generated UTC", "", current.generated, prior.generated, ""],
    ...compareWeeks(current, prior).map(m => [m.label, m.unit, m.a, m.b, m.delta]),
    [], ["Week starting", "Kitchen", "Posted deliveries", "USD"],
    ...[current, prior].flatMap(w => w.kitchens.map(k => [w.start, k.name.trimStart(), k.deliveries, k.value])),
    [], ["Follow-up", current.start], ...followUp(current).map(action => [action.label]),
  ];
  return rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}
