import { addDaysISO } from "@/lib/utils";

export type ValueDelivery = {
  id: string;
  delivery_date: string;
  status: string;
  total_value: number | null;
};
export type ValueLine = {
  delivery_id: string;
  item_id: string | null;
  line_total: number | null;
  quantity: number;
  unit: string;
  is_bonus: boolean | null;
};
export type Expense = { date: string; amount: number | null; category: string };

type Amount = number | null;
type Period = {
  start: string;
  end: string;
  delivered: Amount;
  expenses: Amount;
  difference: Amount;
};
export type ValueReport = {
  current: Period;
  previous: Period;
  weeks: Period[];
  crops: {
    itemId: string;
    value: Amount;
    previous: Amount;
    quantities: [string, number][];
  }[];
};

// Missing rows or prices do not establish a $0 total. Preserve explicit zeroes.
function total(amounts: Amount[]): Amount {
  if (!amounts.length) return null;
  let cents = 0;
  for (const value of amounts) {
    if (value === null || !Number.isFinite(value)) return null;
    cents += Math.round(value * 100);
  }
  return cents / 100;
}

export function estimateContribution(value: Amount, input: string): Amount {
  if (value === null || !/^(?:\d{1,9}(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) return null;
  return total([value, -Number(input)]);
}

/** Compare two equal periods ending yesterday, using the farm's Pacific calendar day. */
export function summarizeValue(
  today: string,
  deliveries: ValueDelivery[],
  lines: ValueLine[],
  expenses: Expense[],
): ValueReport {
  const start = addDaysISO(today, -56);
  const included = new Map<string, ValueDelivery>();
  for (const d of deliveries) {
    if (d.delivery_date < start || d.delivery_date >= today) continue;
    if (d.status === "logged" || d.status === "finalized" || d.status === "closed") {
      included.set(d.id, d);
    }
  }

  // Match Reports: farm totals come from deliveries. Lines, including extras,
  // describe the crop mix and are never added to the farm total a second time.
  function period(offset: number, days: number): Period {
    const first = addDaysISO(today, offset);
    const last = addDaysISO(first, days - 1);
    const within = (date: string) => first <= date && date <= last;
    const delivered = total(Array.from(included.values()).filter(d => within(d.delivery_date)).map(d => d.total_value));
    const spent = total(expenses.filter(e => within(e.date)).map(e => e.amount));
    return {
      start: first,
      end: last,
      delivered,
      expenses: spent,
      difference: spent === null ? null : total([delivered, -spent]),
    };
  }

  const current = period(-28, 28);
  const groups = new Map<string, { recent: Amount[]; prior: Amount[]; byUnit: Map<string, number> }>();
  for (const line of lines) {
    const delivery = included.get(line.delivery_id);
    if (!delivery || !line.item_id) continue;
    const group = groups.get(line.item_id) ?? { recent: [] as Amount[], prior: [] as Amount[], byUnit: new Map<string, number>() };
    if (delivery.delivery_date < current.start) {
      group.prior.push(line.line_total);
    } else {
      group.recent.push(line.line_total);
      if (line.unit && Number.isFinite(line.quantity)) {
        group.byUnit.set(line.unit, (group.byUnit.get(line.unit) ?? 0) + line.quantity);
      }
    }
    groups.set(line.item_id, group);
  }

  const crops = Array.from(groups, ([itemId, group]) => ({
    itemId,
    value: total(group.recent),
    previous: total(group.prior),
    quantities: Array.from(group.byUnit),
  })).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.itemId.localeCompare(b.itemId));
  return {
    current,
    previous: period(-56, 28),
    weeks: Array.from({ length: 4 }, (_, week) => period(-28 + 7 * week, 7)),
    crops,
  };
}
