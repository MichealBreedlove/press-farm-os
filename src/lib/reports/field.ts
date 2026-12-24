import { addDaysISO, todayPacific } from "@/lib/utils";
import { ITEM_CATEGORIES } from "@/lib/constants";
import { costFigures, cropCosts, type CostSetting } from "@/lib/operations/costs";
import { isMeasuredPick } from "@/lib/yield-capture/measurement";

// Postgres date columns are already farm days. Timestamp queries use two
// independent local midnights so a daylight-saving change cannot drop an hour.
function midnight(day: string) {
  const summer = day + "T07:00:00Z";
  return todayPacific(new Date(summer)) === day ? summer : day + "T08:00:00Z";
}

export function reportPeriod(today: string, choice?: string) {
  const month = today.slice(0, 7);
  const rolling = choice === "7" || choice === "28";
  const key = rolling || (choice && /^20\d\d-(0[1-9]|1[0-2])$/.test(choice) && choice <= month) ? choice! : month;
  const start = rolling ? addDaysISO(today, 1 - Number(key)) : key + "-01";
  const end = rolling || key === month ? today : addDaysISO(addDaysISO(start, 32).slice(0, 7) + "-01", -1);
  return { key, start, end, rolling, from: midnight(start), until: midnight(addDaysISO(end, 1)) };
}
export type Period = ReturnType<typeof reportPeriod>;
export type Rows<T> = T[] | null;
export type Shift = { hours: number | null; hourly_rate: number | null };
export type Expense = { amount: number | null; category: string };
export type Delivery = { total_value: number | null; delivery_date: string };
export type PostedDelivery = Delivery & {
  id: string; restaurant_id: string; restaurants: { name: string };
};
export type StorageLoss = {
  id: string; item_id: string; unit: string; quantity: number;
  produce_balances: { item_name: string };
};
export type Crop = { id: string; name: string; category?: string };
export type Portion = {
  id: string; quantity: number; unit: string; size_label?: string | null; is_bonus: boolean | null;
  item_id: string | null; line_total: number | null; items: Crop | null;
  deliveries: { status: string; delivery_date: string };
};
export type Pick = {
  quantity: number; unit: string; source: string; notes: string | null;
  plantings: { crop_name: string; variety: string | null } | null;
};
type Tray = { microgreen_batches: { microgreen_crops: { name: string; variety: string | null } } };
export type Cut = { yield_oz: number; unit: string; microgreen_trays: Tray };
export type Loss = Tray & { lost_reason: string | null };
export type Ordered = {
  id: string; is_shorted: boolean; quantity_requested: number; quantity_fulfilled: number | null;
  unit_type: string | null; size_label: string | null; color_key: string | null; variety_key: string | null;
  menu_section: string | null; replacement_label: string | null; replacement_item_id: string | null;
  replacement_quantity: number | null; replacement_unit: string | null; shortage_reason?: string | null;
  orders: { delivery_date: string; event_date: string | null; restaurants: { name: string } };
  availability_items: { items: { name: string; category?: string; unit_type: string | null } } | null;
};

// Names can repeat across catalog sections (for example, herbs and micros).
function cropLabel(item: { name: string; category?: string }) {
  const category = ITEM_CATEGORIES.find(c => c.value === item.category)?.label || item.category;
  return [item.name, category].filter(Boolean).join(" · ");
}

const cents = (amount: number) => Math.round(amount * 100);
function sumMoney(values: (number | null)[]) {
  if (!values.length || !values.every((v): v is number => v != null && Number.isFinite(v))) return null;
  return values.reduce((sum, v) => sum + cents(v), 0) / 100;
}

// Labor expenses, paid hours and crop allocations can describe the same work.
// Only the expense ledger is subtracted from the value of deliveries.
export function fieldMoney(deliveries: Rows<Delivery>, expenses: Rows<Expense>, shifts: Rows<Shift>) {
  const value = deliveries && sumMoney(deliveries.map(d => d.total_value));
  const cost = expenses && sumMoney(expenses.map(e => e.amount));
  const balance = value == null || cost == null ? null : sumMoney([value, -cost]);
  const hours = shifts?.length && shifts.every(s => s.hours != null && Number.isFinite(s.hours))
    ? shifts.reduce((sum, s) => sum + s.hours!, 0) : null;
  const wages = shifts && sumMoney(shifts.map(s =>
    s.hours == null || s.hourly_rate == null ? null : s.hourly_rate * s.hours));
  return {
    value, cost, balance, hours, wages,
    laborExpense: expenses && sumMoney(expenses.filter(e => e.category.toLowerCase() === "labor").map(e => e.amount)),
    deliveryDays: deliveries && new Set(deliveries.map(d => d.delivery_date)).size,
    missingRates: shifts?.filter(s => s.hourly_rate == null).length ?? null,
  };
}

// Delivery headers include the extras. Never add individual lines a second time.
export function kitchens(rows: Rows<PostedDelivery>) {
  if (!rows) return null;
  const groups = new Map<string, PostedDelivery[]>();
  for (const row of rows) {
    const list = groups.get(row.restaurant_id) ?? [];
    list.push(row);
    groups.set(row.restaurant_id, list);
  }
  return [...groups].map(([id, list]) => ({
    id, name: list[0].restaurants.name, deliveries: list.length,
    days: new Set(list.map(d => d.delivery_date)).size,
    value: sumMoney(list.map(d => d.total_value)),
  })).sort((a,b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.name.localeCompare(b.name));
}

export function storageWaste(rows: Rows<StorageLoss>) {
  if (!rows) return null;
  const totals = new Map<string, { name: string; unit: string; amount: number }>();
  for (const row of rows) {
    const key = row.item_id + "/" + row.unit;
    const group = totals.get(key) ?? { name: row.produce_balances.item_name, unit: row.unit, amount: 0 };
    group.amount += Math.round(row.quantity * 1000);
    totals.set(key, group);
  }
  return [...totals.entries()].map(([key, row]) => ({ key, ...row, amount: row.amount / 1000 }))
    .sort((a,b) => a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
}

export function margins(end: string, lines: Rows<Portion>, settings: Rows<CostSetting>) {
  if (!lines || !settings) return null;
  const crops = new Map<string, Crop>();
  for (const line of lines) if (line.items) crops.set(line.items.id, { ...line.items, name: cropLabel(line.items) });
  try {
    const data = cropCosts(end, [...crops.values()], lines, settings);
    const missing: { id: string; name: string; value: number | null; direct: number | null }[] = [];
    const priced = data.crops.flatMap(crop => {
      const period = crop.periods[data.months[0]];
      const { margin, direct, percent } = costFigures(period);
      if (margin == null || !period.allocation) {
        missing.push({ id: crop.id, name: crop.name, value: period.value, direct });
        return [];
      }
      return [{ id: crop.id, name: crop.name, value: period.value, margin, direct, percent,
        labor: period.allocation.labor, inputs: period.allocation.other,
        perFoot: period.allocation.area ? margin / period.allocation.area : null }];
    });
    return { priced: priced.sort((a,b) => a.margin - b.margin), total: crops.size, missing,
      unlinked: lines.filter(l => !l.items).length };
  } catch {
    return null;
  }
}

function trayCrop(tray: Tray) {
  const crop = tray.microgreen_batches?.microgreen_crops;
  return [crop?.name, crop?.variety].filter(Boolean).join(" · ") || "Unknown tray crop";
}

// Keep the source and original unit visible. A pack on a delivery can be
// the same pack on a harvest sheet, so never sum across the two ledgers.
export function production(picks: Rows<Pick>, cuts: Rows<Cut>, lines: Rows<Portion>) {
  type Row = { name: string; unit: string; first: number; second: number };
  const planting = new Map<string, Row>();
  const trays = new Map<string, Row>();
  const delivered = new Map<string, Row>();
  function add(map: Map<string, Row>, name: string, raw: string, quantity: number, second: boolean) {
    const unit = raw?.trim().toUpperCase() || "Unknown unit";
    const key = JSON.stringify([name, unit]);
    const row = map.get(key) ?? { name, unit, first: 0, second: 0 };
    if (second) row.second += quantity;
    else row.first += quantity;
    map.set(key, row);
  }
  for (const p of picks ?? []) {
    const label = [p.plantings?.crop_name, p.plantings?.variety].filter(Boolean).join(" · ") || "Unknown planting";
    add(planting, label, p.unit, p.quantity, p.source !== "manual" && !isMeasuredPick(p));
  }
  for (const cut of cuts ?? []) add(trays, trayCrop(cut.microgreen_trays), cut.unit, cut.yield_oz, false);
  for (const line of lines ?? []) {
    const label = [line.items ? cropLabel(line.items) : "Unlinked crop", line.size_label].filter(Boolean).join(" · ");
    add(delivered, label, line.unit, line.quantity, !!line.is_bonus);
  }
  const sorted = (map: Map<string, Row>) => [...map.values()].sort((a,b) =>
    a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
  return { planting: picks && sorted(planting), trays: cuts && sorted(trays), delivered: lines && sorted(delivered) };
}

export function losses(lost: Rows<Loss>) {
  if (!lost) return null;
  const groups = new Map<string, { name: string; reason: string; count: number }>();
  for (const tray of lost) {
    const name = trayCrop(tray);
    const reason = tray.lost_reason?.trim() || "No reason entered";
    const key = JSON.stringify([name, reason]);
    const group = groups.get(key) ?? { name, reason, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  return { count: lost.length, groups: [...groups.values()].sort((a,b) => b.count - a.count) };
}

export function shortages(orders: Rows<Ordered>) {
  if (!orders) return null;
  const lines = orders.filter(o => o.is_shorted).map(o => {
    const item = o.availability_items?.items;
    const day = o.orders.delivery_date;
    const kitchen = o.orders.restaurants?.name || "Unknown kitchen";
    const event = !!o.orders.event_date || o.menu_section === "events";
    const name = [item ? cropLabel(item) : "Unknown crop", o.size_label, o.variety_key, o.color_key].filter(Boolean).join(" · ");
    const unit = (o.unit_type?.trim() || item?.unit_type?.split(",")[0]?.trim() || "Unknown unit").toUpperCase();
    const requested = o.quantity_requested;
    const short = Math.max(0, requested - Math.max(0, o.quantity_fulfilled ?? 0));
    const replacement = o.replacement_label || o.replacement_item_id
      ? [o.replacement_quantity, o.replacement_unit?.toUpperCase(), o.replacement_label || "substitute"].filter(v => v != null).join(" ") : null;
    return { id: o.id, day, kitchen, event, name, unit, requested, short, replacement, reason: o.shortage_reason?.trim() };
  }).sort((a,b) => b.day.localeCompare(a.day) || a.kitchen.localeCompare(b.kitchen) || a.name.localeCompare(b.name));
  return { lines, days: new Set(orders.map(o => o.orders.delivery_date)).size, affected: new Set(lines.map(l => l.day)).size };
}
