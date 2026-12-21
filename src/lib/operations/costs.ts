export type Allocation = { labor: number; other: number; area: number | null };
export type CostPeriod = {
  value: number | null;
  allocation: Allocation | null;
  version: string | null;
};
export type CostCrop = { id: string; name: string; periods: Record<string, CostPeriod> };
export type CostData = { today: string; months: [string, string]; crops: CostCrop[] };
export type CostLine = {
  id: string;
  item_id: string | null;
  line_total: number | null;
  deliveries: { delivery_date: string; status: string };
};
export type CostSetting = { key: string; value: string | null; updated_at: string };

export const costKey = (month: string, itemId: string) => "ops_cost_" + month + "_" + itemId;
export function costMonths(today: string): [string, string] {
  const first = new Date(today.slice(0, 7) + "-01T00:00:00Z");
  first.setUTCMonth(first.getUTCMonth() - 1);
  return [today.slice(0, 7), first.toISOString().slice(0, 7)];
}

export function parseAllocation(input: unknown): Allocation | null {
  if (!input || typeof input !== "object") return null;
  const { labor, other, area } = input as Partial<Allocation>;
  const valid = (n: unknown): n is number => typeof n === "number" && n >= 0 &&
    n <= 99999999.99 && Math.round(n * 100) / 100 === n;
  if (!valid(labor) || !valid(other) || !(area === null || (valid(area) && area > 0))) return null;
  return { labor, other, area };
}

const cents = (n: number) => Math.round(n * 100);

export function costFigures({ value, allocation }: CostPeriod) {
  const direct = allocation ? (cents(allocation.labor) + cents(allocation.other)) / 100 : null;
  const margin = direct != null && value != null ? (cents(value) - cents(direct)) / 100 : null;
  return {
    direct,
    margin,
    percent: margin != null && value != null && value > 0 ? margin / value * 100 : null,
    perFoot: allocation?.area && value != null ? value / allocation.area : null,
  };
}

/** Each delivery line is counted once, including extras. Direct costs are allocations
 * of what the farm spent. Never subtract farm-wide expenses again. */
export function cropCosts(
  today: string, items: { id: string; name: string; is_archived?: boolean }[],
  lines: CostLine[], settings: CostSetting[],
): CostData {
  const months = costMonths(today);
  const values = new Map<string, number | null>();
  const saved = new Map(settings.map(s => [s.key, s]));
  const seen = new Set<string>();
  for (const line of lines) {
    const { delivery_date: date, status } = line.deliveries;
    if (!line.item_id || !["logged", "finalized", "closed"].includes(status) ||
        date < months[1] + "-01" || date > today || seen.has(line.id)) continue;
    seen.add(line.id);
    const key = costKey(date.slice(0, 7), line.item_id);
    const sum = values.get(key);
    const amount = line.line_total;
    values.set(key, amount == null || !Number.isFinite(amount) || sum === null
      ? null : (sum ?? 0) + cents(amount));
  }
  const crops: CostCrop[] = [];
  for (const item of items) {
    const periods: Record<string, CostPeriod> = {};
    if (item.is_archived && months.every(m => !saved.has(costKey(m,item.id)) && !values.has(costKey(m,item.id)))) continue;
    for (const month of months) {
      const key = costKey(month, item.id);
      const row = saved.get(key);
      const allocation = row ? parseAllocation(JSON.parse(row.value ?? "null")) : null;
      if (row && (!allocation || !row.updated_at)) throw new Error("Incomplete cost record");
      const amount = values.get(key);
      periods[month] = { value: amount == null ? null : amount / 100, allocation, version: row?.updated_at ?? null };
    }
    crops.push({ id: item.id, name: item.name, periods });
  }
  crops.sort((a,b) => (b.periods[months[0]].value ?? -Infinity) - (a.periods[months[0]].value ?? -Infinity) ||
    a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { today, months, crops };
}
