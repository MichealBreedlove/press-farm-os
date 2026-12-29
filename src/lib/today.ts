/**
 * The Today page's "Needs you" list (2026-12-07). Pure: counts in, lines out.
 * A line appears only when there is something to do — an empty list means the
 * page says "Nothing is waiting on you".
 */
import { monthBounds, monthName, RECEIPT_EARLY_REMINDER_DAYS } from "@/lib/receipts";

export interface TodayInputs {
  today: string; // YYYY-MM-DD, Pacific
  /** Distinct delivery days with a newly submitted chef order. */
  pendingOrders: { today: number; overdue: number; upcoming: number };
  nextDeliveryDate: string | null;
  /** Open recurring sowings due within a week (or late) — not on the calendar until confirmed. */
  sowingsToConfirm: number;
  /** Plantings whose first harvest is within a week. */
  readySoon: number;
  /** Unread chef email replies. */
  chefReplies: number;
  receipts: { going: number; missing: number; sent: boolean };
  /** Harvest lists left with items unchecked (src/lib/harvest-autocomplete.ts). */
  harvestReminders?: { date: string; text: string }[];
}

export interface TodayLine {
  key: `harvest-${string}` | "orders" | "overdue-orders" | "upcoming-orders" | "sowings" | "ready" | "replies" | "receipts";
  text: string;
  href: string;
  tone: "normal" | "warn";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A farm order is one delivery day, even when several kitchens or event
 * submissions share it. Only submitted rows need a new farm handoff.
 * In-progress rows have already been sent to receiving.
 */
export function pendingOrderDays(rows: readonly { delivery_date: string; status: string }[], today: string) {
  const dates = new Set(rows.filter(row => row.status === "submitted" && row.delivery_date).map(row => row.delivery_date));
  const counts = { today: 0, overdue: 0, upcoming: 0 };
  for (const date of dates) {
    if (date === today) counts.today++;
    else if (date < today) counts.overdue++;
    else counts.upcoming++;
  }
  return counts;
}

/** Days from `date` to the last day of its month (0 on the last day). */
export function daysToMonthEnd(date: string): number {
  return Number(monthBounds(date.slice(0, 7)).end.slice(8)) - Number(date.slice(8));
}

export function todayLines(i: TodayInputs): TodayLine[] {
  const lines: TodayLine[] = (i.harvestReminders ?? []).map((r) => ({
    key: `harvest-${r.date}` as const, text: r.text, href: `/admin/orders/${r.date}`, tone: "warn" as const,
  }));
  if (i.pendingOrders.overdue > 0) {
    lines.push({ key: "overdue-orders", text: `${plural(i.pendingOrders.overdue, "overdue order", "overdue orders")}`,
      href: "/admin/orders?view=pending&when=overdue", tone: "warn" });
  }
  if (i.pendingOrders.today > 0) {
    lines.push({ key: "orders", text: `${plural(i.pendingOrders.today, "order", "orders")} to pick and pack today`,
      href: `/admin/orders/${i.today}`, tone: "normal" });
  }
  if (i.pendingOrders.upcoming > 0) {
    lines.push({ key: "upcoming-orders", text: `${plural(i.pendingOrders.upcoming, "upcoming order", "upcoming orders")}`,
      href: "/admin/orders?view=pending&when=upcoming", tone: "normal" });
  }
  if (i.sowingsToConfirm > 0) {
    lines.push({
      key: "sowings",
      text: `${plural(i.sowingsToConfirm, "scheduled sowing", "scheduled sowings")} to confirm — sowed or skipped`,
      href: "/admin/crop-plan",
      tone: "normal",
    });
  }
  if (i.readySoon > 0) {
    lines.push({
      key: "ready",
      text: `${plural(i.readySoon, "planting", "plantings")} with an estimated harvest start within a week — check availability`,
      href: i.nextDeliveryDate ? `/admin/availability/${i.nextDeliveryDate}` : "/admin/availability",
      tone: "normal",
    });
  }
  if (i.chefReplies > 0) {
    lines.push({ key: "replies", text: `${plural(i.chefReplies, "chef email reply", "chef email replies")} to read`, href: "/admin/inbox", tone: "normal" });
  }
  // Receipts: only near the month's end, and only until the month is sent.
  const left = daysToMonthEnd(i.today);
  if (!i.receipts.sent && left <= RECEIPT_EARLY_REMINDER_DAYS && i.receipts.going + i.receipts.missing > 0) {
    const month = i.today.slice(0, 7);
    const when = left === 0 ? "today" : `in ${plural(left, "day", "days")}`;
    const missing = i.receipts.missing > 0 ? `, ${i.receipts.missing} with no receipt attached` : "";
    lines.push({
      key: "receipts",
      text: `${monthName(month)} receipts are due to purchasing ${when} — ${i.receipts.going} ready${missing}`,
      href: `/admin/expenses/receipts?month=${month}`,
      tone: "warn",
    });
  }
  return lines;
}
