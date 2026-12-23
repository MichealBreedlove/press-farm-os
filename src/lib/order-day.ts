/** Reporting only. Repeat chef submissions may add to the same kitchen order. */
export function countsAsOrder(status: string): boolean {
  return status === "submitted" || status === "in_progress" || status === "fulfilled";
}

/** A single date contributes at most one order day, regardless of kitchen count. */
export function orderDayCount(orders: readonly { status: string }[]): 0 | 1 {
  return orders.some((order) => countsAsOrder(order.status)) ? 1 : 0;
}
