import type { Params } from "./admin-workspaces";
import { isValidMonth } from "./expenses";

// Keep the same first value as ExplorerView, and never copy a second view or a redirect target.
export function exploreQuery(filters: Params): string {
  const query = new URLSearchParams({ view: "explore" });
  for (const key of ["period", "restaurant", "q", "from", "to"]) {
    const raw = filters[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value) query.set(key, value);
  }
  return query.toString();
}

export function orderListHref(date: string, query: Params): string {
  if (query.view === "explore") return "/admin/orders?" + exploreQuery(query);
  if (query.view === "pending") {
    const when = query.when === "overdue" || query.when === "upcoming" ? query.when : "all";
    return "/admin/orders?view=pending&when=" + when;
  }
  return "/admin/orders?date=" + encodeURIComponent(date);
}

export function deliveryListHref(date: string, month: Params[string]): string {
  const list = "/admin/orders?view=deliveries";
  return typeof month === "string" && isValidMonth(month) && date.startsWith(month + "-")
    ? list + "&month=" + month
    : list;
}
