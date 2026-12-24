import { deliveryDesk, prioritized, type Alert, type BriefingData } from "./alerts";

// Static examples only. No calls to live staff, order, or weather services.
export function sampleBriefing(): BriefingData {
  const today = "2026-12-21";
  const press = { restaurant_id: "p", restaurants: { name: "PRESS" } };
  const under = { restaurant_id: "u", restaurants: { name: "Understudy" } };
  const yesterday = { ...under, id: "prev", delivery_date: "2026-12-20", status: "in_progress" };
  const { days, orders, alerts } = deliveryDesk(today, [
    yesterday,
    { ...press, id: "p1", delivery_date: today, status: "submitted" },
    { ...press, id: "p2", delivery_date: "2026-12-23", status: "submitted" },
    { ...under, id: "u2", delivery_date: "2026-12-23", status: "submitted" },
  ], [{ ...yesterday, id: "log", status: "logged", closed_at: null }], [
    { id: "k", order_id: "p1", quantity_requested: 5, quantity_fulfilled: 3, unit_type: "lbs",
      replacement_label: "Rainbow chard", availability_items: { items: { name: "Kale", unit_type: "lbs" } } },
  ]);
  const shift: Alert[] = [
    { id: "rows", area: "Crew", day: "2026-12-20", label: "Field task", title: "Check drip lines",
      detail: "Alex · Farm · Quadrant 2 · Rows 6–8", href: "/admin/tasks", action: "Open tasks" },
    { id: "sow", area: "Planting", day: today, label: "Planting task", title: "Sow radishes",
      detail: "Sam · Farm · Quadrant 1 · Row 3", href: "/admin/tasks", action: "Open tasks" },
    { id: "basil", area: "Harvest", day: "2026-12-23", label: "Possible shortage", title: "Basil · PRESS, Understudy",
      detail: "18 BU left to pick through this date. Estimated gap of 6 BU. Check stock before cutting.",
      check: true, href: "/admin/planning", action: "Review demand" },
  ];
  return { today, days, orders, alerts: prioritized([...alerts, ...shift], today), warnings: [] };
}
