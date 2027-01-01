import type { Params } from "@/lib/admin-workspaces";
import { AdminSections } from "@/components/admin/AdminSections";

export function OrdersViewSwitch({ view, dateParam, query }: {
  view: "date" | "explore" | "deliveries" | "pending";
  dateParam?: string;
  query?: Params;
}) {
  return <AdminSections name="orders" active={view} date={dateParam} query={query} />;
}
