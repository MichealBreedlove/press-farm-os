/**
 * Admin calendar — shared data shapes.
 *
 * Everything that crosses the server → client boundary for /admin/calendar
 * (and GET /api/calendar) is declared here so the page, the API route and
 * the client grid all agree on one contract. Plain JSON only — no Dates.
 */

import type { ForecastCalendarEvent } from "@/lib/forecasting";

/** Toggleable layers on the calendar grid + day panel. */
export type CalendarLayer =
  | "orders"
  | "deliveries"
  | "tasks"
  | "harvest"
  | "events"
  | "notes"
  | "labor"
  | "plantings"
  | "foraging";

export const CALENDAR_LAYERS: CalendarLayer[] = [
  "orders",
  "deliveries",
  "tasks",
  "harvest",
  "events",
  "notes",
  "labor",
  "plantings",
  "foraging",
];

export interface CalendarOrder {
  id: string;
  restaurant: string;
  status: string;
  itemCount: number;
  shortedCount: number;
  eventName: string | null;
  eventDate: string | null;
}

export interface CalendarDelivery {
  id: string;
  restaurant: string;
  status: string;
  total: number;
  itemCount: number;
}

export interface CalendarTask {
  id: string;
  title: string;
  type: string;
  source: string;
  priority: number;
  status: string;
  dueTime: string | null;
  /** "Week of …" / "By the end of …"; the task sits on the last day of it. */
  window?: string;
  linkedName: string | null;
}

export interface CalendarNote {
  id: string;
  text: string;
  category: string;
}

export interface CalendarEventRequest {
  id: string;
  /** "order" = an Events-team order shown on its event date;
   *  "request" = a legacy chef request from the retired /events queue. */
  kind: "order" | "request";
  eventName: string | null;
  restaurant: string;
  /** Request: the item asked for. Order: "N lines". */
  itemName: string;
  quantity: number;
  unit: string;
  status: string;
  /** Order only — the delivery date the order ships on. */
  deliveryDate: string | null;
}

export interface CalendarLabor {
  hours: number;
  workers: string[];
  entries: number;
}

/** One dated step of a planting on the Planting Calendar (the Plantings layer). */
export interface CalendarPlanting {
  plantingId: string;
  date: string;
  kind: "sow" | "transplant" | "harvest_start" | "pull";
  /** "Radish · French Breakfast" */
  label: string;
  /** "Quadrant 1 · Rows 4-5", when placed. Admin calendar only. */
  where: string | null;
  /** True once the planting's status says this step already happened. */
  done: boolean;
}

/** A wild food in season in the month shown (the Foraging layer — by month, not by day). */
export interface CalendarForage {
  slug: string;
  name: string;
  peak: boolean;
}

export interface CalendarDay {
  date: string;
  /** Row from delivery_dates, if this is a scheduled delivery day. */
  deliveryDate: { id: string; orderingOpen: boolean; dayOfWeek: string } | null;
  availabilityPublished: boolean;
  /** Receiver "Finish & Send" went out for this date. */
  notified: boolean;
  orders: CalendarOrder[];
  deliveries: CalendarDelivery[];
  tasks: CalendarTask[];
  notes: CalendarNote[];
  eventRequests: CalendarEventRequest[];
  harvest: ForecastCalendarEvent[];
  labor: CalendarLabor | null;
  plantings: CalendarPlanting[];
}

export interface CalendarMonth {
  /** 1-indexed month key, e.g. "2026-09". */
  key: string;
  year: number;
  /** 1-indexed. */
  month: number;
  from: string;
  to: string;
  days: Record<string, CalendarDay>;
  /** A failed order query must not be presented as a zero-order month. */
  ordersUnavailable?: boolean;
  /** Restaurant names in display order, for consistent lane ordering. */
  restaurants: string[];
  /** In season to forage this month, peak first. */
  foraging: CalendarForage[];
  generatedAt: string;
}

/** Raw rows the aggregator consumes — kept loose so the fetch layer can pass
 *  Supabase results straight through and tests can hand-build fixtures. */
export interface CalendarRawRows {
  deliveryDates: Array<{ id: string; date: string; day_of_week: string | null; ordering_open: boolean | null }>;
  orders: Array<{
    id: string;
    delivery_date: string;
    status: string;
    event_name: string | null;
    event_date: string | null;
    restaurant: { name: string } | { name: string }[] | null;
    order_items: Array<{ id: string; is_shorted: boolean | null }> | null;
  }>;
  deliveries: Array<{
    id: string;
    delivery_date: string;
    status: string;
    total_value: number | null;
    restaurants: { name: string } | { name: string }[] | null;
    delivery_items: Array<{ id: string }> | null;
  }>;
  notifyRows: Array<{ delivery_date: string }>;
  publishedDates: string[];
  tasks: Array<{
    id: string;
    title: string;
    type: string;
    source: string;
    priority: number;
    status: string;
    due_date: string;
    due_kind?: string | null;
    due_time: string | null;
    item_id: string | null;
    microgreen_crop_id: string | null;
  }>;
  taskItemNames: Record<string, string>;
  taskCropNames: Record<string, string>;
  notes: Array<{ id: string; date: string; text: string; category: string }>;
  eventRequests: Array<{
    id: string;
    needed_by_date: string;
    event_name: string | null;
    quantity: number;
    unit: string;
    status: string;
    item: { name: string } | { name: string }[] | null;
    restaurant: { name: string } | { name: string }[] | null;
  }>;
  labor: Array<{ date: string; hours: number | null; worker_name: string }>;
  /** Events-team orders with an event_date inside the month (keyed on that date). */
  eventOrders: Array<{
    id: string;
    event_date: string;
    event_name: string | null;
    delivery_date: string;
    status: string;
    restaurant: { name: string } | { name: string }[] | null;
    order_items: Array<{ id: string }> | null;
  }>;
  harvest: ForecastCalendarEvent[];
  /** Planting steps, already dated (see `calendarPlantingSteps`). Optional so older fixtures still build. */
  plantings?: CalendarPlanting[];
  restaurants: string[];
}
