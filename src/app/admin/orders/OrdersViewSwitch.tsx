import { AdminSections } from "@/components/admin/AdminSections";

export function OrdersViewSwitch({ view, dateParam }: {
  view: "date" | "explore" | "deliveries" | "pending";
  dateParam?: string;
}) {
  return <AdminSections name="orders" active={view} date={dateParam} />;
}
