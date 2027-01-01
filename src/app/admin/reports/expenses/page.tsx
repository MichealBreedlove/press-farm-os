import { redirect } from "next/navigation";
import { isValidMonth } from "@/lib/expenses";
import type { SectionProps } from "@/lib/admin-workspaces";

// Older report bookmarks may point at a particular expense month.
export default async function AdminReportsExpensesPage({ searchParams }: SectionProps) {
  const { month } = await searchParams;
  redirect(typeof month === "string" && isValidMonth(month)
    ? "/admin/expenses?month=" + month
    : "/admin/expenses");
}
