import { addDaysISO } from "@/lib/utils";
import { formatLocation, sanitizeLocation } from "@/lib/tasks/location";
import { nextAction, plantingLabel } from "@/lib/planting-calendar/compute";
import type { PlantingRow } from "@/lib/planting-calendar/types";
import type { CrewData, CrewTask } from "@/lib/operations/crew";

export const amount = (n: number) => n > 0 && n < 0.001 ? "<0.001" : Number(n.toFixed(3)).toString();
export type Area = "Deliveries" | "Harvest" | "Crew" | "Planting";
export type Alert = {
  id: string; area: Area; day: string; label: string; title: string;
  detail: string; href: string; action: string; check?: boolean;
};
type Ticket = {
  id: string; restaurant_id: string; restaurants: { name: string }; delivery_date: string; status: string;
};
export type Order = Ticket;
export type Drop = Ticket & { closed_at: string | null };
export type Shortage = {
  id: string; order_id: string; quantity_requested: number; quantity_fulfilled: number | null;
  unit_type: string | null; replacement_label: string | null;
  availability_items: { items: { name: string; unit_type: string | null } | null } | null;
};
export const LOOKBACK = 14;
export const attention = (a: Alert, today: string) => !!a.check || a.day <= today;
export function prioritized(rows: Alert[], today: string) {
  function rank(a: Alert) {
    return a.check && a.day <= today ? 0 : a.day < today ? 1 : a.day === today ? 2 : a.check ? 3 : 4;
  }
  return rows.slice().sort((a,b) => rank(a) - rank(b) || a.day.localeCompare(b.day) ||
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

// One handoff per kitchen and date, even if there are multiple event tickets.
// A past date alone cannot establish whether a physical delivery was missed.
export function deliveryDesk(today: string, orders: Order[], drops: Drop[], short: Shortage[]) {
  const first = addDaysISO(today, -LOOKBACK), last = addDaysISO(today, 6);
  const relevant = (t: Ticket) => t.delivery_date >= first && t.delivery_date <= last;
  const key = (t: Ticket) => t.delivery_date + "/" + t.restaurant_id;
  const posted = new Map(drops.filter(d => relevant(d) && (d.closed_at || ["logged","finalized","closed"].includes(d.status)))
    .map(d => [key(d), d]));
  const valid = new Map(orders.filter(o => relevant(o) &&
    ["submitted","in_progress","fulfilled"].includes(o.status)).map(o => [o.id, o]));
  const handoffs = new Map<string, Ticket>();
  const days = new Set<string>();
  let count = 0;
  for (const o of valid.values()) {
    if (o.delivery_date >= today) { days.add(o.delivery_date); count++; }
    if (o.status === "fulfilled") continue;
    if (!handoffs.has(key(o)) || o.status === "submitted") handoffs.set(key(o), o);
  }
  const locked = (d: Drop | undefined) => d && (d.closed_at || d.status === "closed" || d.status === "finalized");
  const alerts: Alert[] = [];
  for (const [k, o] of handoffs) {
    const d = posted.get(k);
    if (locked(d)) continue;
    const day = o.delivery_date;
    const sent = !!d || o.status === "in_progress";
    alerts.push({ id: "delivery/" + k, area: "Deliveries", day,
      title: o.restaurants.name,
      label: d ? "Awaiting sign-off" : day < today ? "Verify delivery" : sent ? "Check handoff" : "Pack order",
      detail: d ? "Delivery logged. Confirm the receiver has checked it and signed by name."
        : sent ? "Sent to receiving. Confirm the drop-off and receipt."
        : day < today ? "No delivery logged. Check with the kitchen before arranging another trip."
        : "Check the order and pack this kitchen’s portion.",
      check: day < today, href: "/admin/orders/" + day, action: "Review day" });
  }
  for (const s of new Map(short.map(s => [s.id, s])).values()) {
    const o = valid.get(s.order_id);
    if (!o || o.status === "fulfilled" || locked(posted.get(key(o)))) continue;
    const item = s.availability_items?.items;
    const unit = s.unit_type?.trim() || item?.unit_type?.split(",").map(u => u.trim()).find(Boolean) || "units";
    const missing = Number(s.quantity_requested) - Math.max(0, Number(s.quantity_fulfilled ?? 0));
    if (!(missing > 0)) continue;
    alerts.push({ id: "short/" + s.id, area: "Harvest", day: o.delivery_date, check: true,
      title: (item?.name || "Produce") + " · " + o.restaurants.name, label: "Recorded shortage",
      detail: amount(missing) + " " + unit + " short of " + amount(Number(s.quantity_requested)) +
        " ordered." + (s.replacement_label ? " Replacement recorded · " + s.replacement_label : " Confirm with the kitchen."),
      href: "/admin/orders/" + o.delivery_date, action: "Review shortage" });
  }
  return { alerts, days: days.size, orders: count };
}

export function crewDesk({ crew, plants, tasks }: { crew: CrewData; plants: PlantingRow[]; tasks: CrewTask[] }) {
  const names = new Map(crew.people.map(p => [p.id, p.name]));
  const assignments = new Map(tasks.map(t => [t.id, t]));
  const linked = new Set(tasks.filter(t => t.planting_id && t.status !== "cancelled")
    .map(t => t.planting_id + "/" + (t.planting_step || t.type)));
  const alerts: Alert[] = [];
  const last = addDaysISO(crew.today, 6);
  for (const w of crew.work) {
    if (w.done || w.due > last) continue;
    const task = assignments.get(w.id);
    const planting = ["sow", "transplant"].includes(task?.planting_step || task?.type || "");
    const people = w.assignees.map(id => names.get(id) || "Check assignment").join(", ") || "Unassigned";
    alerts.push({ id: "work/" + w.id, area: planting ? "Planting" : "Crew", day: w.due,
      label: planting ? "Planting task" : w.ownerOnly ? "Owner task" : "Field task",
      title: w.title, detail: [people, formatLocation(w)].filter(Boolean).join(" · "),
      href: "/admin/tasks", action: "Open tasks" });
  }
  // Include the next calendar deadline even when automatic tasks are off.
  // Never duplicate an existing task or bypass a snoozed step.
  for (const p of plants) {
    const next = nextAction(p, crew.today);
    if (!next || next.date > last || !["sow","transplant"].includes(next.kind) ||
        linked.has(p.id + "/" + next.kind)) continue;
    alerts.push({ id: "plant/" + p.id, area: "Planting", day: next.date,
      title: (next.kind === "sow" ? "Sow " : "Transplant ") + plantingLabel(p),
      label: "Calendar deadline", detail: formatLocation(sanitizeLocation(p)) || p.location || "Confirm the location and assign work.",
      href: "/admin/crop-plan", action: "Check calendar" });
  }
  return alerts;
}

export type BriefingData = {
  today: string; alerts: Alert[]; days: number | null; orders: number | null; warnings: string[];
};
